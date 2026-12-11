import { z } from 'zod'
import { REFERENCE_KINDS } from '../contracts/reference'
import { TEXT_SOURCES } from '../core/sourceText'
import { REFERENCE_EXCERPT_MAX_LENGTH, REFERENCE_RESULT_MAX } from './referenceSearch'

/**
 * What the reference answers, shared by the MCP tools' output schemas and the OpenAPI document. Every object is loose,
 * so its JSON Schema allows properties it doesn't name: a minor version adds optional fields, and a client validating
 * a newer answer against the schema it already holds still accepts it.
 */
export const revisionsSchema = z.record(z.string(), z.string())
const attributionSchema = z.array(z.string())

export const factionSummarySchema = z.looseObject({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  datasheets: z.number().int().nonnegative(),
  detachments: z.number().int().nonnegative(),
})

export const documentSummarySchema = z.looseObject({ id: z.string(), title: z.string(), url: z.string() })

export const referenceIndexSchema = z.looseObject({
  corpusRevision: z.string(),
  revisions: revisionsSchema,
  kinds: z.record(z.string(), z.number().int().nonnegative()),
  factions: z.array(factionSummarySchema),
  missionPacks: z.array(documentSummarySchema),
  ruleDocuments: z.array(
    z.looseObject({ id: z.string(), slug: z.string(), title: z.string(), sections: z.number().int().nonnegative(), url: z.string() }),
  ),
})

export const textSourcesSchema = z.array(z.looseObject({ source: z.enum(TEXT_SOURCES), url: z.url(), id: z.string().optional() })).meta({
  deprecated: true,
  description:
    'Deprecated: a later version removes these pointers once every rule has a VS Data summary. Where withheld rules text lives upstream, given only where Praetorium has no summary of the rule: the pinned file, its source, and the id of the record holding it there when the file has one.',
})

const summarySourceSchema = z
  .looseObject({ title: z.string(), url: z.string().optional(), page: z.string().optional() })
  .describe('The official source the summary was checked against: its title, and its page and address where it has them.')
const summaryCitationsSchema = z
  .array(
    z.looseObject({
      type: z.string(),
      title: z.string(),
      url: z.string().optional(),
      page: z.string().optional(),
      appVersion: z.string().optional(),
      dataBuild: z.number().optional(),
      releaseDate: z.string().optional(),
    }),
  )
  .describe('The official publications the summary cites: the app, by its version and data build, or a publisher’s document.')
const summaryProvisionalSchema = z
  .literal(true)
  .describe('Present where VS Data has not checked the summary against an official source yet.')
const summaryRecordSchema = z
  .looseObject({ kind: z.string(), id: z.string() })
  .describe(
    'The VS Data record the summary is, by its kind and id, where Praetorium found the summary by its record rather than by the words a rule prints.',
  )

export const ruleSummarySchema = z
  .looseObject({
    text: z.string(),
    when: z.string().optional(),
    target: z.string().optional(),
    effect: z.string().optional(),
    restrictions: z.string().optional(),
    source: summarySourceSchema.optional(),
    citations: summaryCitationsSchema.optional(),
    provisional: summaryProvisionalSchema.optional(),
    grouped: z
      .array(
        z.looseObject({
          name: z.string(),
          source: summarySourceSchema.optional(),
          citations: summaryCitationsSchema.optional(),
          provisional: summaryProvisionalSchema.optional(),
          record: summaryRecordSchema.optional(),
        }),
      )
      .optional()
      .describe('For a summary grouping several rules, what each was checked against, by the rule’s name.'),
    record: summaryRecordSchema.optional(),
  })
  .describe(
    'Praetorium’s own wording of the rule, in Markdown: a summary written for Praetorium, not the official text. A Stratagem’s summary written in parts also gives its when, target, effect and restrictions apart. Credit it by its source and citations.',
  )

export const referenceSectionSchema = z.looseObject({
  id: z.string(),
  title: z.string(),
  text: z.string(),
  url: z.string(),
  ruleSummary: ruleSummarySchema.optional(),
  textSources: textSourcesSchema.optional(),
})

export const referenceDocumentSchema = z.looseObject({
  id: z.string(),
  kind: z.enum(REFERENCE_KINDS),
  title: z.string(),
  faction: z.string().nullable(),
  url: z.string(),
  sections: z.array(referenceSectionSchema),
  revisions: revisionsSchema,
  attribution: attributionSchema,
})

export const referenceSearchResultSchema = z.looseObject({
  id: z.string(),
  kind: z.enum(REFERENCE_KINDS),
  title: z.string(),
  faction: z.string().nullable(),
  url: z.string(),
  section: z.looseObject({
    id: z.string(),
    title: z.string(),
    url: z.string(),
    ruleSummary: ruleSummarySchema.optional(),
    textSources: textSourcesSchema.optional(),
  }),
  excerpt: z.string().max(REFERENCE_EXCERPT_MAX_LENGTH),
  revisions: revisionsSchema,
  attribution: attributionSchema,
})

export const referenceSearchResponseSchema = z.looseObject({
  query: z.string(),
  results: z.array(referenceSearchResultSchema).max(REFERENCE_RESULT_MAX),
  revisions: revisionsSchema,
  nextCursor: z.string().nullable(),
})

/** A detachment a unit index lists when no detachment is chosen, so an assistant can compare them before choosing. */
export const unitIndexDetachmentSchema = z.looseObject({
  name: z.string(),
  points: z.number().nullable(),
  dispositions: z.array(z.string()),
  rules: z.array(z.string()),
  enhancements: z.array(z.looseObject({ name: z.string(), points: z.number().nullable() })),
  referenceId: z.string(),
})

export const unitSummarySchema = z.looseObject({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  group: z.string(),
  allied: z.boolean(),
  alliedFaction: z.string().nullable(),
  points: z.number().nullable(),
  limit: z.number().int().nonnegative().nullable(),
  nonMatchedPlay: z
    .enum(['legends', 'crucible'])
    .optional()
    .describe('Set on a Legends or Crucible datasheet, listed only when nonMatchedPlay is asked for.'),
  keywords: z.array(z.string()),
  composition: z.array(z.string()),
  costs: z.array(
    z.looseObject({
      models: z.string(),
      cost: z.string(),
      keyword: z.string().optional(),
      faction: z.string().optional(),
      detachment: z.string().optional(),
      allied: z.string().optional(),
      mix: z.string().optional(),
      copies: z.string().optional(),
    }),
  ),
  canLead: z.array(z.string()),
  canSupport: z.array(z.string()),
  canBeLedBy: z.array(z.string()),
  canBeSupportedBy: z.array(z.string()),
  url: z.string().nullable(),
  referenceId: z.string().nullable(),
})

const citationSchema = z.looseObject({ id: z.string(), name: z.string(), referenceId: z.string(), url: z.string() })
const matchupSideSchema = z.looseObject({
  disposition: citationSchema,
  mission: citationSchema.loose().describe('The primary mission: its card, caps, and deployments it allows, with the page that cites it.'),
})

const objectiveLocation = z.looseObject({ id: z.string(), position: z.looseObject({ x: z.number(), y: z.number() }) })
const objectiveMarkers = z
  .array(
    z.discriminatedUnion('type', [
      objectiveLocation.extend({ type: z.literal('central') }),
      objectiveLocation.extend({ type: z.enum(['home', 'expansion']), player: z.enum(['attacker', 'defender']) }),
    ]),
  )
  .nullable()
  .describe(
    'Scoring markers in board inches from the top left. The player role identifies the marker on the map. All markers start uncontrolled. Null means the objective setup could not be verified.',
  )
const objectiveSource = z.looseObject({ title: z.string(), url: z.string().optional(), page: z.string().optional() })

export const missionMatchupSchema = z.looseObject({
  pack: citationSchema,
  url: z.string(),
  you: matchupSideSchema,
  opponent: matchupSideSchema,
  terrain: z.array(
    z.looseObject({
      id: z.string(),
      name: z.string(),
      variant: z.number().nullable(),
      deploymentId: z.string().nullable(),
      referenceId: z.string(),
      url: z.string().nullable(),
      objectives: objectiveMarkers.optional(),
      objectiveSource: objectiveSource.optional(),
    }),
  ),
  deployments: z.array(
    z.looseObject({
      id: z.string(),
      name: z.string(),
      referenceId: z.string(),
      url: z.string().nullable(),
    }),
  ),
  revisions: revisionsSchema,
  attribution: attributionSchema,
})
