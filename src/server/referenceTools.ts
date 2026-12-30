import { z } from 'zod'
import { REFERENCE_KINDS } from '../contracts/reference'
import {
  activeReferenceCorpus,
  referenceDocumentFor,
  referenceMissionMatchupFor,
  referenceRecordFor,
  referenceUnitsFor,
} from './referenceApi'
import { publishedRevisions, referenceDocumentMarkdown } from './referenceCorpus'
import {
  REFERENCE_FILTER_MAX_LENGTH,
  REFERENCE_QUERY_MAX_LENGTH,
  REFERENCE_RESULT_MAX,
  searchReference,
  validReferenceCursor,
} from './referenceSearch'
import {
  factionSummarySchema,
  referenceDocumentSchema,
  referenceIndexSchema,
  referenceSearchResponseSchema,
  revisionsSchema,
  missionMatchupSchema,
  unitIndexDetachmentSchema,
  unitSummarySchema,
} from './referenceSchemas'
import { referenceFactions, referenceIndex } from './referenceService'
import { filterReferenceRecord, largeRecordNote } from './referenceRecordFilter'
import { READ_ONLY_TOOL, structured, toolError, type AgentTools } from './agentTools'
import { app } from './app'

export function registerReferenceTools(server: AgentTools) {
  server.registerTool(
    'search_reference',
    {
      title: 'Search the Praetorium game reference',
      description:
        'Searches Praetorium’s missions, force dispositions, deployments, terrain, rules, detachments, and datasheets by name, number, keyword, and value, then datasheets and detachments whose abilities, stratagems or enhancements say the words searched for, such as objective control remains for an ability that keeps an objective. Returns bounded excerpts with canonical URLs, source revisions, and attribution; a match found by what an ability says names that ability and points at its section. A result whose section is a rule carries its ruleSummary: VS Data’s original summary of the rule, never the official text, and its excerpt comes from that summary.',
      inputSchema: {
        query: z
          .string()
          .trim()
          .min(2)
          .max(REFERENCE_QUERY_MAX_LENGTH)
          .describe('A name, a printed rule number, an ability, a weapon, or a keyword.'),
        kinds: z.array(z.enum(REFERENCE_KINDS)).max(REFERENCE_KINDS.length).optional(),
        faction: z.string().trim().min(1).max(REFERENCE_FILTER_MAX_LENGTH).optional(),
        pack: z.string().trim().min(1).max(REFERENCE_FILTER_MAX_LENGTH).optional(),
        document: z.string().trim().min(1).max(REFERENCE_FILTER_MAX_LENGTH).optional(),
        limit: z.number().int().min(1).max(REFERENCE_RESULT_MAX).default(10),
        cursor: z
          .string()
          .refine((value) => validReferenceCursor(value), 'Cursor is not valid.')
          .optional(),
      },
      outputSchema: referenceSearchResponseSchema.shape,
      annotations: READ_ONLY_TOOL,
    },
    async ({ query, kinds, faction, pack, document, limit, cursor }) => {
      const corpus = await activeReferenceCorpus()
      if (!corpus) return unavailable()
      const input = { query, kinds, faction, pack, document, limit, cursor }
      const result = searchReference(corpus, input, await app().searchIndexFor())
      return structured(result, { results: result.results.length, filtered: Boolean(kinds?.length || faction || pack || document) })
    },
  )
  server.registerTool(
    'get_reference',
    {
      title: 'Read one Praetorium reference result',
      description:
        'Reads the complete bounded document returned by search_reference, with its revisions and attribution. Each section that is a rule, ability, stratagem, enhancement, detachment rule, mission card or core rule carries its ruleSummary: VS Data’s original summary of the rule, never the official text, with a stratagem’s when, target, effect and restrictions apart where its summary is written in parts, and record naming the VS Data record it is. Answer rules questions from it, and say when a section has none.',
      inputSchema: { id: referenceIdSchema },
      outputSchema: referenceDocumentSchema.shape,
      annotations: READ_ONLY_TOOL,
    },
    async ({ id }) => {
      const found = await referenceDocumentFor(id)
      if (!found) return unavailable()
      const { document } = found
      if (!document) return notFound(id)
      return { content: [{ type: 'text', text: referenceDocumentMarkdown(document) }], structuredContent: document }
    },
  )
  server.registerTool(
    'get_reference_record',
    {
      title: 'Read structured Praetorium reference data',
      description:
        'Returns the structured record behind a search result, including mission cards, force dispositions (missions by opposing disposition, detachments that offer them), deployments, terrain geometry, detachments, and datasheets. Read scoring markers from a terrain record’s objectives or a deployment record’s objectiveSets entry for the chosen layout. Each rule in it, such as an ability, stratagem, enhancement, detachment rule, mission card, award or action, carries its ruleSummary: VS Data’s original summary of the rule, never the official text, where it has one. A datasheet’s or detachment’s provenance carries no definitions or datacards, as /api/reference/v2 answers. A terrain layout’s geometry, a mission pack or a large datasheet runs to tens of thousands of characters, and such an answer starts with a note naming its largest sections: pass sections to read only the named top-level fields of data, such as ["objectives"] to leave out a terrain layout’s geometry or ["profiles"] for a datasheet’s weapons, and layout with a terrain layout id to read one of a deployment’s objectiveSets or a mission’s setups. A filtered answer keeps the record’s id, name, url, revisions, attribution and source citations, leaves out the document’s sections, and lists in filter which sections it left out. A section the record lacks is named in filter with the valid ones; a call naming none it has, or an unknown layout, is refused with them. Each mission of a mission pack is also its own record, mission:<pack id>:<mission id>.',
      inputSchema: {
        id: referenceIdSchema,
        sections: z
          .array(z.string().trim().min(1).max(REFERENCE_FILTER_MAX_LENGTH))
          .min(1)
          .max(50)
          .optional()
          .describe(
            'Top-level field names of the record’s data to return: a datasheet’s profiles (weapons and models), abilities, wargearOptions, loadout, composition, costs, keywords or leaders, a detachment’s rules, enhancements, upgrades or stratagems, or a terrain layout’s objectives. Omit it for the whole record. Fields that identify and cite the record are always kept.',
          ),
        layout: z
          .string()
          .trim()
          .min(1)
          .max(REFERENCE_FILTER_MAX_LENGTH)
          .optional()
          .describe(
            'A terrain layout id, with or without its terrain: prefix, to keep only that layout in a deployment’s objectiveSets or a mission’s setups.',
          ),
      },
      outputSchema: {
        note: z.string().optional().describe('On a large unfiltered answer, how to read only part of it.'),
        document: referenceDocumentSchema,
        data: z.unknown(),
        filter: z
          .looseObject({
            sections: z.array(z.string()),
            omitted: z.array(z.string()),
            layout: z.string().nullable(),
            missing: z.array(z.string()).optional(),
            note: z.string().optional(),
          })
          .optional()
          .describe(
            'On a filtered answer, the data fields it holds, the ones it left out, and the layout it kept; missing names the asked sections the record lacks, and note which field answered an asked name and the valid ones.',
          ),
      },
      annotations: READ_ONLY_TOOL,
    },
    async ({ id, sections, layout }) => {
      const found = await referenceRecordFor(id)
      if (!found) return unavailable()
      const result = found.record
      if (!result) return notFound(id)
      if (sections || layout !== undefined) {
        const filtered = filterReferenceRecord(result, { sections, layout })
        if (filtered.error !== undefined) return toolError('validation', filtered.error)
        return structured(filtered.record, { filtered: true, large: false })
      }
      const note = largeRecordNote(result, JSON.stringify(result).length)
      return structured(note ? { note, ...result } : result, { filtered: false, large: Boolean(note) })
    },
  )
  server.registerTool(
    'list_factions',
    {
      title: 'List factions in the Praetorium reference',
      description: 'Lists the factions that can be used to narrow reference searches.',
      inputSchema: {},
      outputSchema: { factions: z.array(factionSummarySchema), revisions: revisionsSchema },
      annotations: READ_ONLY_TOOL,
    },
    async () => {
      const corpus = await activeReferenceCorpus()
      if (!corpus) return unavailable()
      return structured({ factions: referenceFactions(corpus), revisions: publishedRevisions(corpus.catalogue.revisions) })
    },
  )
  server.registerTool(
    'list_reference',
    {
      title: 'List the Praetorium reference catalogue',
      description: 'Discovers available factions, mission packs, rule documents, reference kinds, and active source revisions.',
      inputSchema: {},
      outputSchema: referenceIndexSchema.shape,
      annotations: READ_ONLY_TOOL,
    },
    async () => {
      const corpus = await activeReferenceCorpus()
      if (!corpus) return unavailable()
      return structured(referenceIndex(corpus))
    },
  )
  server.registerTool(
    'list_units',
    {
      title: 'List compact faction units for roster planning',
      description:
        'Returns every pickable unit in one bounded response with unit-size costs, composition, attachment relationships, roster limits, roles, keywords, and links. Without a detachment or query it also lists every detachment the faction can take, with its detachment points, Force dispositions, rule names, and enhancement costs and ruleSummary, so you can compare them before choosing. Include a detachment, including one a chapter takes from its codex, to list only the units it allows and receive its rules, enhancements, upgrades, and stratagems by name, cost, and timing without opening every unit page. Each carries its ruleSummary, VS Data’s original summary of the rule, where it has one. Each enhancement’s bearer says who may take it beyond the keywords its summary’s Bearer line names, such as a CHARACTER that is not an EPIC HERO. A unit’s points is what its smallest size costs in this battle size and detachment, including any wargear or enhancement the detachment makes it take; costs is the official points table for every size. Legends and Crucible datasheets are left out unless nonMatchedPlay is true. Each unit’s limit counts that datasheet alone in an empty list; the Crucible datasheets, marked nonMatchedPlay crucible, also share crucibleUnitLimit, so a list holds at most that many Crucible units in all, whichever datasheets they come from. A large faction such as a Space Marine chapter can exceed what an assistant reads at once, so pass query to list only the units whose name or keywords contain it; a query nothing contains lists the units whose names are close to it, so a misspelt name still finds its unit. A query leaves the detachments out, which makes it the short way to look up a unit’s id; set listDetachments true to have both. To see which units and detachments the faction’s top tournament finishes take, call list_winning_lists rather than relying on memory.',
      inputSchema: {
        faction: z
          .string()
          .trim()
          .min(1)
          .max(REFERENCE_FILTER_MAX_LENGTH)
          .describe('Faction id, URL slug, or display name from list_reference.'),
        battleSize: z.number().int().min(1).max(10_000).optional().describe('Battle size in points for size-dependent limits.'),
        detachment: z
          .string()
          .trim()
          .min(1)
          .max(REFERENCE_FILTER_MAX_LENGTH)
          .optional()
          .describe('Detachment id, slug, or display name. Omit it, with no query, to compare every detachment the faction can take.'),
        nonMatchedPlay: z
          .boolean()
          .default(false)
          .describe('Also list Legends and Crucible datasheets, which matched play does not allow.'),
        query: z
          .string()
          .trim()
          .min(1)
          .max(REFERENCE_FILTER_MAX_LENGTH)
          .optional()
          .describe(
            'List only units whose name or keywords contain this text, such as Terminator or Character, or else units whose names are close to it.',
          ),
        listDetachments: z
          .boolean()
          .optional()
          .describe(
            'Whether to list every detachment the faction can take. Defaults to true, or to false with a query; a detachment always leaves the others out.',
          ),
      },
      outputSchema: {
        faction: factionSummarySchema,
        battleSize: z.number().int().nullable(),
        nonMatchedPlay: z.boolean(),
        query: z.string().nullable(),
        detachment: z.unknown().nullable(),
        detachments: z.array(unitIndexDetachmentSchema).nullable(),
        crucibleUnitLimit: z
          .number()
          .int()
          .nonnegative()
          .nullable()
          .describe(
            'How many Crucible units a list holds in all, across every Crucible datasheet; null when no Crucible datasheet is listed.',
          ),
        units: z.array(unitSummarySchema),
        revisions: revisionsSchema,
      },
      annotations: READ_ONLY_TOOL,
    },
    async ({ faction, battleSize, detachment, nonMatchedPlay, query, listDetachments = !query }) => {
      const found = await referenceUnitsFor(faction, { battleSize, detachment, nonMatchedPlay, query })
      if (!found) return unavailable()
      const result = found.units
      if (!result)
        return found.faction
          ? toolError(
              'not_found',
              `${found.faction.name} has no detachment named ${detachment}. Its detachments are: ${found.detachments.join(', ') || 'none'}.`,
            )
          : toolError('not_found', `No faction is named ${faction}. Use a faction id, slug, or name from list_factions.`)
      return structured(listDetachments ? result : { ...result, detachments: null }, {
        units: result.units.length,
        detachment: Boolean(detachment),
        query: Boolean(query),
      })
    },
  )
  server.registerTool(
    'get_mission_matchup',
    {
      title: 'Resolve a mission matchup',
      description:
        'Resolves two force dispositions, in the current mission pack or a named one, to the primary mission each side plays (its card: scoring awards, caps, actions, timing), the terrain layouts and deployments for the pairing, and canonical URLs and reference ids for each. Set includeObjectives to true for the chosen terrain layout’s marker positions and types. Home and expansion markers name the attacker or defender. A null objectives field means the layout’s setup is unavailable. Pass each value by id, slug, or name; an unknown or ambiguous value is refused with the valid options. Each card, award and action carries its ruleSummary, VS Data’s original summary of what it asks for and scores, never the official text, where it has one.',
      inputSchema: {
        pack: z
          .string()
          .trim()
          .min(1)
          .max(REFERENCE_FILTER_MAX_LENGTH)
          .optional()
          .describe('Mission pack id or name from list_reference missionPacks. Omit it for the current pack.'),
        yourDisposition: z
          .string()
          .trim()
          .min(1)
          .max(REFERENCE_FILTER_MAX_LENGTH)
          .optional()
          .describe(
            'Your force disposition, such as Take and Hold. Both dispositions are needed; one left out is refused with the options.',
          ),
        opponentDisposition: z
          .string()
          .trim()
          .min(1)
          .max(REFERENCE_FILTER_MAX_LENGTH)
          .optional()
          .describe('The opponent’s force disposition.'),
        includeObjectives: z
          .boolean()
          .optional()
          .describe('Include the objective marker positions and scoring types on each terrain layout.'),
      },
      outputSchema: missionMatchupSchema.shape,
      annotations: READ_ONLY_TOOL,
    },
    async (query) => {
      const found = await referenceMissionMatchupFor(query)
      if (!found) return unavailable()
      if ('error' in found) return toolError('not_found', found.error)
      return structured(found.matchup)
    },
  )
}

const referenceIdSchema = z
  .string()
  .min(1)
  .max(400)
  .describe(
    'A reference id such as datasheet:necrons:necron-warriors: a result id from search_reference, a mission pack id from list_reference, or a referenceId from list_units or simulate_combat. Names, URLs, and unit ids are not reference ids.',
  )

const notFound = (id: string) =>
  toolError(
    'not_found',
    `No reference record has the id ${id}. Search for it with search_reference and pass a result id, or pass a referenceId from list_units.`,
  )

const unavailable = () => toolError('unavailable', 'Praetorium reference data is temporarily unavailable.')
