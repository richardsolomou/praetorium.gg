import fs from 'node:fs'
import path from 'node:path'
import { setImmediate as yieldToEventLoop } from 'node:timers/promises'
import { replaceFileSync } from './replaceFile'
import { z } from 'zod'
import { completeSteps, type Steps } from '../shared/steps'
import { structureDatasheetProfiles } from '../core/datasheetStructure'
import { compareText, plainDashes } from '../core/text'
import { countBy, remember, uniqueBy } from '../core/collections'
import { datasheetSlugFor } from '../core/datasheetSlug'
import { routeSlug } from '../core/slug'
import type {
  CanonicalCatalogue,
  CanonicalCatalogueIssue,
  CanonicalDatasheet,
  CanonicalDetachment,
  CanonicalFieldResolution,
  CanonicalSourceName,
  Datasheet,
} from '../contracts/catalogue'
import type { RuleDocument } from '../contracts/rules'
import { datasheetIn, vsCompositionOf, vsModelCountOf } from '../shared/catalogue'
import { vsLoadoutOf, vsWargearOptionsOf } from '../shared/vsDataLoadout'
import { vsDatasheetTransportLinesOf, vsDecidesJoining, vsPrintsTransportRule } from '../shared/vsDatasheetReference'
import { vsReferenceKeywordsOf, vsReferenceProfilesOf, withVsReferenceKeywords, withVsReferenceProfiles } from '../shared/vsReferenceSheet'
import { vsReferenceUnitSheet } from '../shared/vsOnlySheet'
import { armyFactionKey, holdsNoBsdataBooks, vsOnlyUnitsIn } from '../shared/vsDataOffers'
import { hasTextTokens, publishedFacts } from '../core/sourceText'
import { catalogueDirectory, loadCatalogue } from './catalogueIndex'
import { datasheetsOf, isReferenceDatasheet, type LoadedCatalogue } from '../shared/catalogueIndex'
import { isOfferedDatasheetIn } from '../shared/catalogueUnit'
import { describeDatasheetAbilities } from '../shared/datasheetDescriptions'
import { detachmentReference } from '../shared/detachmentReference'
import { factionsFor } from '../shared/factionReferences'
import { factionDisplayName } from '../shared/factionNames'
import { loadRules } from './rules'
import { type LoadedRules } from '../shared/rules'
import { mfmCopyLabel, mfmCostRows } from '../shared/mfm'
import { readSharedJson } from './sharedJson'
import { readRevisions } from './catalogueSources'
import { frozenNameIn } from './vsDataPoints'
import { mfmUnitFor } from '../shared/unitPoints'
import { vsCostRows } from '../shared/vsDataPoints'
import { costConditions } from '../core/datasheet'

export const CANONICAL_CATALOGUE_FORMAT = 'praetorium.canonical-catalogue.v1' as const
export const CANONICAL_CATALOGUE_COMPILER_VERSION = 89 as const

const characteristicSchema = z.object({
  name: z.string(),
  value: z.string(),
  baseValue: z.string().optional(),
  modifiers: z.array(z.string()).optional(),
  kind: z.enum([
    'movement',
    'toughness',
    'save',
    'wounds',
    'leadership',
    'objective-control',
    'invulnerable-save',
    'base-size',
    'range',
    'attacks',
    'ballistic-skill',
    'weapon-skill',
    'strength',
    'armour-penetration',
    'damage',
    'keywords',
    'other',
  ]),
})

const keywordRuleSchema = z.object({ name: z.string(), description: z.string(), vsDataId: z.string().optional() })
const relationshipSchema = z.object({
  kind: z.enum(['leader', 'support']).optional(),
  nonMatchedPlay: z.enum(['legends', 'crucible']).nullable().optional(),
  name: z.string(),
  entryId: z.string().nullable(),
  route: z.object({ catalogueId: z.string(), slug: z.string() }).nullable(),
})

const sourceNameSchema = z.enum(['definitions', 'points', 'rules', 'datacards', 'battlemaster', 'summaries'])
const fieldResolutionSchema = z.object({
  sources: z.array(sourceNameSchema),
  strategy: z.enum(['single-source', 'sources-agree', 'merged', 'source-priority', 'fallback', 'unresolved']),
})

const canonicalDatasheetSchema = z.object({
  catalogueId: z.string(),
  faction: z.string(),
  attribution: z.string().nullable(),
  id: z.string(),
  /** The VS Data unit the sheet is (`Datasheet.vsUnitId`), which the reference page reads VS Data by. */
  vsUnitId: z.string().optional(),
  slug: z.string(),
  referenceRoute: z.object({ catalogueId: z.string(), slug: z.string() }).nullable(),
  name: z.string(),
  points: z.number().nullable(),
  keywords: z.array(z.string()),
  modelKeywords: z.array(z.object({ models: z.array(z.string()), keywords: z.array(z.string()) })).optional(),
  profiles: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      type: z.string(),
      count: z.number().optional(),
      equipmentName: z.string().optional(),
      kind: z.enum(['unit', 'ranged-weapon', 'melee-weapon', 'transport', 'rule', 'other']),
      values: z.array(characteristicSchema),
    }),
  ),
  abilities: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      source: z.string().optional(),
      description: z.string().nullable(),
      kind: z.enum(['core', 'faction', 'datasheet', 'rule', 'upgrade', 'wargear']),
      // The VS Data ability a sheet holds that the catalogue prints no text for, whose summary agents and the page read by it.
      vsDataId: z.string().optional(),
      models: z.string().optional(),
      condition: z.string().optional(),
    }),
  ),
  composition: z.array(z.string()),
  modelCount: z.string().optional(),
  loadout: z.string().nullable(),
  wargearOptions: z.array(z.string()),
  baseSize: z.string().nullable(),
  transport: z.string().nullable(),
  transportRule: z.boolean().optional(),
  costs: z.array(
    z.object({
      models: z.string(),
      cost: z.string(),
      keyword: z.string().nullable(),
      faction: z.string().nullable(),
      detachment: z.string().nullable(),
      allied: z.string().optional(),
      mix: z.string().optional(),
      copies: z.string().transform(mfmCopyLabel).optional(),
    }),
  ),
  attachments: z.array(relationshipSchema),
  leadsBeside: z.array(z.object({ hosts: z.array(z.string()), beside: z.array(z.string()).optional() })).optional(),
  leaders: z.array(relationshipSchema),
  supporters: z.array(relationshipSchema),
  keywordRules: z.array(keywordRuleSchema),
  provenance: z.object({
    rules: z.object({ revision: z.string(), unitId: z.string(), resolution: z.literal('external-reference') }).nullable(),
    fields: z.object({
      identity: fieldResolutionSchema,
      points: fieldResolutionSchema,
      keywords: fieldResolutionSchema,
      profiles: fieldResolutionSchema,
      abilities: fieldResolutionSchema,
      composition: fieldResolutionSchema,
      loadout: fieldResolutionSchema,
      wargear: fieldResolutionSchema,
      baseSize: fieldResolutionSchema,
      transport: fieldResolutionSchema,
      costs: fieldResolutionSchema,
      relationships: fieldResolutionSchema,
    }),
  }),
})

const canonicalDetachmentSchema = z.object({
  catalogueId: z.string(),
  faction: z.string(),
  factionSlug: z.string(),
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  points: z.number().nullable(),
  dispositions: z.array(z.string()),
  rules: z.array(
    z.object({ name: z.string(), description: z.string().nullable(), vsDataId: z.string().optional(), bsdataId: z.string().optional() }),
  ),
  enhancements: z.array(
    z.object({ name: z.string(), points: z.number().nullable(), description: z.string().nullable(), vsDataId: z.string().optional() }),
  ),
  upgrades: z.array(
    z.object({ name: z.string(), points: z.number().nullable(), description: z.string().nullable(), vsDataId: z.string().optional() }),
  ),
  stratagems: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      cp: z.number().nullable(),
      type: z.string().nullable(),
      phases: z.array(z.string()),
      turn: z.string().nullable(),
    }),
  ),
  keywordRules: z.array(keywordRuleSchema),
  attribution: z.string(),
})

const issueSchema = z.object({
  // The compile reports neither join kind since compiler 83; an audit still reads older artifacts that do.
  kind: z.enum([
    'missing-source-record',
    'source-name-fallback',
    'source-field-conflict',
    'source-field-fallback',
    'unclassified-profile',
    'unclassified-characteristic',
  ]),
  severity: z.enum(['notice', 'warning']),
  catalogueId: z.string(),
  entryId: z.string(),
  path: z.string(),
  message: z.string(),
})

const ruleDocumentSchema = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
  sections: z.array(
    z.object({
      id: z.string(),
      slug: z.string(),
      title: z.string(),
      entries: z.array(
        z.object({
          id: z.string(),
          code: z.string().nullable(),
          anchor: z.string(),
          formerAnchors: z.array(z.string()),
          title: z.string(),
          clarifications: z.array(z.object({ id: z.string(), code: z.string().nullable(), anchor: z.string(), title: z.string() })),
          cost: z.number().nullable(),
        }),
      ),
    }),
  ),
  provenance: z.object({ summaries: z.object({ revision: z.string() }) }),
})

const canonicalCatalogueSchema = z.object({
  format: z.literal(CANONICAL_CATALOGUE_FORMAT),
  compilerVersion: z.union([
    z.literal(1),
    z.literal(3),
    z.literal(4),
    z.literal(5),
    z.literal(6),
    z.literal(12),
    z.literal(13),
    z.literal(14),
    z.literal(15),
    z.literal(16),
    z.literal(61),
    z.literal(62),
    z.literal(63),
    z.literal(64),
    z.literal(65),
    z.literal(66),
    z.literal(67),
    z.literal(68),
    z.literal(69),
    z.literal(70),
    z.literal(71),
    z.literal(72),
    z.literal(73),
    z.literal(74),
    z.literal(75),
    z.literal(76),
    z.literal(77),
    z.literal(78),
    z.literal(79),
    z.literal(80),
    z.literal(81),
    z.literal(82),
    z.literal(83),
    z.literal(84),
    z.literal(85),
    z.literal(86),
    z.literal(87),
    z.literal(88),
    z.literal(CANONICAL_CATALOGUE_COMPILER_VERSION),
  ]),
  revisions: z.record(z.string(), z.string()),
  datasheets: z.array(canonicalDatasheetSchema),
  detachments: z.array(canonicalDetachmentSchema).default([]),
  ruleDocuments: z.array(ruleDocumentSchema),
  issues: z.array(issueSchema),
})

export function compileCanonicalDetachments(loaded: LoadedCatalogue, rules: LoadedRules | null): CanonicalDetachment[] {
  if (!rules) return []
  return factionsFor(loaded, rules)
    .factions.flatMap((faction) =>
      faction.detachments.flatMap((detachment) => {
        if (!faction.referenceDetachmentIds.includes(detachment.id)) return []
        const reference = detachmentReference(loaded, rules, faction.id, detachment.slug)
        if (!reference) return []
        return [
          {
            ...reference,
            catalogueId: faction.id,
            faction: faction.displayName,
            factionSlug: faction.slug,
            id: detachment.id,
            slug: detachment.slug,
          },
        ]
      }),
    )
    .toSorted((left, right) => compareText(left.faction, right.faction) || compareText(left.name, right.name))
}

const resolution = (sources: readonly CanonicalSourceName[], strategy: CanonicalFieldResolution['strategy']): CanonicalFieldResolution => ({
  sources: [...sources],
  strategy,
})

const sourceOrUnresolved = (source: CanonicalSourceName | null) =>
  source ? resolution([source], 'single-source') : resolution([], 'unresolved')

const uniqueSources = (sources: readonly CanonicalSourceName[]) => [...new Set(sources)]

function singleUnqualifiedPoint(costs: readonly CanonicalDatasheet['costs'][number][]) {
  const unqualified = costs.filter((cost) => !costConditions(cost).length)
  if (unqualified.length !== 1 || !/^\d+$/.test(unqualified[0]!.cost)) return null
  return Number(unqualified[0]!.cost)
}

function issuesFor(sheet: CanonicalDatasheet, definitionsPoints: number | null): CanonicalCatalogueIssue[] {
  const issues: CanonicalCatalogueIssue[] = []
  if (sheet.points !== null && definitionsPoints !== null && sheet.points !== definitionsPoints) {
    issues.push({
      kind: 'source-field-conflict',
      severity: 'warning',
      catalogueId: sheet.catalogueId,
      entryId: sheet.id,
      path: '/points',
      message: `${sheet.name} uses VS Data ${sheet.points} points for reference display over BSData ${definitionsPoints}`,
    })
  }
  for (const [profileIndex, profile] of sheet.profiles.entries()) {
    if (profile.kind === 'other') {
      issues.push({
        kind: 'unclassified-profile',
        severity: 'warning',
        catalogueId: sheet.catalogueId,
        entryId: sheet.id,
        path: `/profiles/${profileIndex}`,
        message: `${sheet.name} has an unclassified profile type named ${profile.type}`,
      })
    }
    if (!['unit', 'ranged-weapon', 'melee-weapon'].includes(profile.kind)) continue
    for (const [valueIndex, value] of profile.values.entries()) {
      if (value.kind !== 'other') continue
      issues.push({
        kind: 'unclassified-characteristic',
        severity: 'warning',
        catalogueId: sheet.catalogueId,
        entryId: sheet.id,
        path: `/profiles/${profileIndex}/values/${valueIndex}`,
        message: `${sheet.name} has an unclassified ${profile.type} characteristic named ${value.name}`,
      })
    }
  }
  return issues
}

/**
 * A Transport profile's values as programs read them: a value that is only rules text publishes nothing, so it states
 * the VS Data capacity instead (`capacity`), or is left out where there is none, as is a profile with no value left.
 */
function withTransportCapacity(profiles: CanonicalDatasheet['profiles'], capacity: string | null): CanonicalDatasheet['profiles'] {
  return profiles.flatMap((profile) => {
    if (profile.kind !== 'transport') return [profile]
    const values = profile.values.flatMap((value) =>
      !hasTextTokens(value.value) || publishedFacts(value.value) ? [value] : capacity ? [{ ...value, value: capacity }] : [],
    )
    return values.length ? [{ ...profile, values }] : []
  })
}

/**
 * Where a sheet's profiles come from: VS Data's lines (`vsProfiles`), BSData's, or both, where a profile VS Data prints no
 * line for, as a Transport's, stays BSData's or VS Data's capacity fills it in.
 */
function profilesResolution(vsProfiles: boolean, profiles: CanonicalDatasheet['profiles'], transport: string | null) {
  const kept = profiles.some((profile) => !['unit', 'ranged-weapon', 'melee-weapon'].includes(profile.kind))
  const filled = Boolean(transport) && profiles.some((profile) => profile.kind === 'transport')
  if (vsProfiles) return kept ? resolution(['definitions', 'summaries'], 'merged') : sourceOrUnresolved('summaries')
  return filled ? resolution(['definitions', 'summaries'], 'merged') : sourceOrUnresolved('definitions')
}

/** A compile that pauses before each datasheet; a driver decides whether other work runs in between. */
export type CanonicalCatalogueSteps = Steps<CanonicalCatalogue>

const COOPERATIVE_SLICE_MS = 20

/** Runs a compile in short slices, so requests are served between them. */
export async function completeStepsCooperatively<T>(steps: Steps<T>): Promise<T> {
  let step = steps.next()
  while (!step.done) {
    await yieldToEventLoop()
    const deadline = performance.now() + COOPERATIVE_SLICE_MS
    do step = steps.next()
    while (!step.done && performance.now() < deadline)
  }
  return step.value
}

export function compileCanonicalCatalogue(loaded: LoadedCatalogue, revisions: Record<string, string>, rules: LoadedRules | null = null) {
  return completeSteps(canonicalCatalogueSteps(loaded, revisions, rules))
}

/**
 * A reference datasheet as its source prints it, before VS Data's fields fill it in (`canonicalSheet`): the source its
 * identity, abilities and other fields VS Data doesn't decide come from, the catalogue tree's or VS Data's alone; whether
 * its Unit and weapon profiles and its keywords are VS Data's; and the points the catalogue tree prices it at.
 */
type SourceSheet = {
  sheet: Datasheet
  source: 'definitions' | 'summaries'
  vsProfiles: boolean
  vsKeywords: boolean
  definitionsPoints: number | null
}

/** A book's reference datasheet as the catalogue tree prints it, with its VS Data unit's profiles and keywords. */
function treeSheet(loaded: LoadedCatalogue, catalogueId: string, entryId: string, rules: LoadedRules | null): SourceSheet | null {
  const entry = loaded.index.definitions.get(entryId)
  if (!entry || !isOfferedDatasheetIn(loaded, catalogueId, entryId, entry, true) || !isReferenceDatasheet(loaded, catalogueId, entryId))
    return null
  const projected = datasheetIn(loaded, catalogueId, entryId)
  if (!projected) return null
  // Its Unit and weapon profiles are its VS Data unit's, its other profiles, as a Transport's, staying the catalogue's;
  // described after, so its weapon keyword rules are those of the weapons it prints.
  const vsProfiles = vsReferenceProfilesOf(loaded, catalogueId, entryId)
  const described = describeDatasheetAbilities(
    loaded,
    catalogueId,
    withVsReferenceProfiles(loaded, catalogueId, entryId, projected),
    rules,
    { reference: true },
  )
  if (!described) return null
  // Its keywords are its VS Data unit's, read by the frozen entry ID it keeps, as it keeps its name and route.
  return {
    sheet: withVsReferenceKeywords(loaded, catalogueId, entryId, described),
    source: 'definitions',
    vsProfiles: Boolean(vsProfiles),
    vsKeywords: Boolean(vsReferenceKeywordsOf(loaded, catalogueId, entryId)),
    definitionsPoints: described.points,
  }
}

/**
 * A book's reference datasheet of a unit VS Data defines, read from VS Data alone (`vsReferenceUnitSheet`), as a catalogue
 * with no BSData books prints one: its stat and weapon lines and keywords where VS Data prints them as a page does, else
 * its own stat lines and keywords.
 */
function vsSheet(
  loaded: LoadedCatalogue,
  catalogueId: string,
  entryId: string,
  unit: VsUnit,
  rules: LoadedRules | null,
): SourceSheet | null {
  const unitSheet = vsReferenceUnitSheet(loaded, catalogueId, entryId, unit)
  // Its name prints with plain hyphens, as its profiles' do (`vsReferenceProfilesOf`), for VS Data writes some names with a
  // non-breaking one, as Caladius Grav‑Tank, which search and a copied name would miss.
  const sheet = unitSheet && { ...unitSheet, name: plainDashes(unitSheet.name), ...vsModelCountOf(loaded, catalogueId, entryId) }
  const described = describeDatasheetAbilities(
    loaded,
    catalogueId,
    sheet && withVsReferenceProfiles(loaded, catalogueId, entryId, sheet),
    rules,
  )
  if (!described) return null
  return {
    sheet: withVsReferenceKeywords(loaded, catalogueId, entryId, described),
    source: 'summaries',
    vsProfiles: true,
    vsKeywords: true,
    definitionsPoints: null,
  }
}

type VsUnit = ReturnType<typeof vsOnlyUnitsIn>[number]['unit']

/**
 * The reference datasheets a book prints, each read when the compile reaches it: with no BSData books, as once the
 * catalogue is gone, each unit it offers by the frozen entry ID its lists hold (`vsOnlyUnitsIn`) whose page is the
 * book's (`printsPageIn`); else each datasheet the catalogue tree files in the book.
 */
function sourceSheetsOf(loaded: LoadedCatalogue, catalogueId: string, rules: LoadedRules | null) {
  if (!holdsNoBsdataBooks(loaded))
    return [...datasheetsOf(loaded.index, catalogueId)].map((entryId) => ({
      entryId,
      read: () => treeSheet(loaded, catalogueId, entryId, rules),
    }))
  // A unit a book offers under two entry IDs prints one page, under the ID the frozen map reads as the unit in every
  // book, as a Ministorum Priest's own, rather than one it reads so only in this book, as another army's copy of it.
  const own = ({ entryId, unit }: { entryId: string; unit: VsUnit }) => Number(loaded.vsRoster?.units[entryId] === unit.id)
  const offered = vsOnlyUnitsIn(loaded, catalogueId)
    .filter(({ unit }) => printsPageIn(loaded, catalogueId, unit))
    .toSorted((left, right) => own(right) - own(left))
  return uniqueBy(offered, ({ unit }) => unit.id).map(({ entryId, unit }) => ({
    entryId,
    read: () => vsSheet(loaded, catalogueId, entryId, unit, rules),
  }))
}

/** The VS Data faction of each book, and the Faction keyword its army is named by, as a unit's records spell it. */
const bookFactions = new WeakMap<LoadedCatalogue, Map<string, { faction: string; keyword: string }>>()

function bookFactionsOf(loaded: LoadedCatalogue) {
  return remember(
    bookFactions,
    loaded,
    () =>
      new Map(
        loaded.factions.flatMap(({ id }) => {
          const faction = loaded.vs?.saved.faction(id)
          const record = faction ? loaded.vs?.definitions.get('faction', faction) : undefined
          return faction && record ? [[id, { faction, keyword: armyFactionKey(record.name) }] as const] : []
        }),
      ),
  )
}

/**
 * Whether a unit a book offers has its page there, as a catalogue tree files one (`isReferenceDatasheet`): where its
 * Faction keywords name two or more books' armies, as a Deathwatch unit's ADEPTUS ASTARTES and DEATHWATCH, in each book
 * offering it; where they name one, in that army's book alone; where they name none, in its own faction's book, and in
 * each book offering it where no book is its faction's, as an Unaligned Forces fortification's.
 */
function printsPageIn(loaded: LoadedCatalogue, catalogueId: string, unit: VsUnit) {
  const books = bookFactionsOf(loaded)
  const book = books.get(catalogueId)
  const armies = new Set([...books.values()].map((each) => each.keyword))
  const named = new Set((unit.data.factionKeywords ?? []).map(armyFactionKey).filter((keyword) => armies.has(keyword)))
  if (named.size > 1) return true
  if (named.size === 1) return Boolean(book && named.has(book.keyword))
  return unit.data.faction === book?.faction || ![...books.values()].some((each) => each.faction === unit.data.faction)
}

/**
 * A reference datasheet with VS Data's fields filled in, and where each comes from. Costs, base, loadout and wargear are
 * VS Data's alone: where its release has none, the sheet shows none and lists the field unresolved, a VS Data gap, rather
 * than BSData's or a card's value.
 */
function canonicalSheet(
  loaded: LoadedCatalogue,
  faction: LoadedCatalogue['factions'][number],
  entryId: string,
  { sheet: described, source, vsProfiles, vsKeywords, definitionsPoints }: SourceSheet,
  rules: LoadedRules | null,
): CanonicalDatasheet {
  const baseSize = described.baseSize || null
  // Count lines VS Data fields, as every sheet's are: none where VS Data enrols no unit for the datasheet.
  const vsComposition = vsCompositionOf(loaded, faction.id, entryId)
  // The loadout in the reference page's words, from VS Data (`vsLoadoutOf`).
  const vsLoadout = vsLoadoutOf(loaded, faction.id, entryId)
  // The wargear options in the reference page's words, from VS Data; a card's own option words are rules text, published
  // only as tokens that agents read as nothing, so none is kept.
  const vsWargearOptions = vsWargearOptionsOf(loaded, faction.id, entryId)
  // What the transport carries in Praetorium's words, from VS Data: the card's transport rule and BSData's Capacity are
  // rules texts, published only as tokens that agents and the reference index read as nothing.
  const transport = vsDatasheetTransportLinesOf(loaded, faction.id, entryId)?.join(' ') ?? null
  const profiles = withTransportCapacity(structureDatasheetProfiles(described.profiles), transport)
  // VS Data's prices in the field manual's shape, where it prices the datasheet.
  const vsUnit = mfmUnitFor(loaded, faction.id, entryId)
  const pricedCosts = vsUnit ? mfmCostRows(vsUnit) : []
  // VS Data's rows for other armies and Detachments print too, labelled, beside the one its own list pays.
  const vsDataCosts = vsUnit
    ? vsCostRows(loaded.vsPoints, faction.id, entryId)?.map((row) => (row.copies ? { ...row, copies: mfmCopyLabel(row.copies) } : row))
    : undefined
  const sourceCosts = vsDataCosts ?? pricedCosts
  const costPoint = singleUnqualifiedPoint(pricedCosts)
  const pointSources = uniqueSources([
    ...(definitionsPoints === null ? [] : (['definitions'] as const)),
    ...(sourceCosts.length ? (['summaries'] as const) : []),
  ])
  const pointsResolution = !sourceCosts.length
    ? sourceOrUnresolved(null)
    : costPoint === null
      ? resolution(pointSources, 'unresolved')
      : definitionsPoints === null
        ? sourceOrUnresolved('summaries')
        : resolution(pointSources, definitionsPoints === costPoint ? 'sources-agree' : 'source-priority')
  return {
    ...described,
    catalogueId: faction.id,
    faction: factionDisplayName(faction.name, rules?.factionNames),
    // No card's words reach a sheet, so none needs its credit.
    attribution: null,
    points: sourceCosts.length ? costPoint : null,
    profiles,
    baseSize,
    composition: vsComposition ?? [],
    loadout: vsLoadout,
    wargearOptions: vsWargearOptions ?? [],
    transport,
    transportRule: vsPrintsTransportRule(loaded, faction.id, entryId),
    costs: sourceCosts,
    provenance: {
      rules: null,
      fields: {
        identity: sourceOrUnresolved(source),
        points: pointsResolution,
        keywords: sourceOrUnresolved(vsKeywords ? 'summaries' : source),
        profiles:
          source === 'definitions'
            ? profilesResolution(vsProfiles, profiles, transport)
            : sourceOrUnresolved(profiles.length ? 'summaries' : null),
        abilities: resolution([source], 'single-source'),
        composition: sourceOrUnresolved(vsComposition?.length ? 'summaries' : null),
        loadout: sourceOrUnresolved(vsLoadout ? 'summaries' : null),
        wargear: sourceOrUnresolved(vsWargearOptions ? 'summaries' : null),
        baseSize: sourceOrUnresolved(baseSize ? 'summaries' : null),
        transport: sourceOrUnresolved(transport ? 'summaries' : null),
        costs: sourceOrUnresolved(sourceCosts.length ? 'summaries' : null),
        // Who it joins and who joins it: VS Data's record alone, or the catalogue's reading where none decides (`datasheetAttachmentOf`).
        relationships: sourceOrUnresolved(vsDecidesJoining(loaded, faction.id, entryId) ? 'summaries' : source),
      },
    },
  }
}

/**
 * Sheets read from VS Data alone with their page addresses, which no catalogue tree slugs: each by the name the frozen
 * map keeps for its entry ID, so an address a player saved still opens it whatever VS Data now calls it, else by its
 * name; told apart by its entry ID where another page in its book shares the name (`datasheetSlugFor`), as a tree's are.
 */
function withVsRoutes(loaded: LoadedCatalogue, sheets: readonly CanonicalDatasheet[]): CanonicalDatasheet[] {
  const frozenName = frozenNameIn(loaded.edition?.id ?? loaded.servedEdition?.id)
  const baseOf = (sheet: CanonicalDatasheet) => routeSlug(frozenName(sheet.id) ?? sheet.name)
  const named = countBy(sheets, (sheet) => `${sheet.catalogueId}\0${baseOf(sheet)}`)
  const routed = sheets.map((sheet) => {
    const faction = loaded.factions.find((candidate) => candidate.id === sheet.catalogueId)!
    const slug = datasheetSlugFor(baseOf(sheet), sheet.id, (named.get(`${sheet.catalogueId}\0${baseOf(sheet)}`) ?? 0) > 1)
    return {
      ...sheet,
      slug,
      referenceRoute: { catalogueId: loaded.edition ? faction.id : routeSlug(factionDisplayName(faction.name)), slug },
    }
  })
  // A unit's leaders and those it joins link the pages of their entry IDs, where the book prints one.
  const routes = new Map(routed.map((sheet) => [`${sheet.catalogueId}\0${sheet.id}`, sheet.referenceRoute]))
  const linked = (catalogueId: string, relationships: CanonicalDatasheet['attachments']) =>
    relationships.map((relationship) =>
      relationship.route || !relationship.entryId
        ? relationship
        : { ...relationship, route: routes.get(`${catalogueId}\0${relationship.entryId}`) ?? null },
    )
  return routed.map((sheet) => ({
    ...sheet,
    attachments: linked(sheet.catalogueId, sheet.attachments),
    leaders: linked(sheet.catalogueId, sheet.leaders),
    supporters: linked(sheet.catalogueId, sheet.supporters),
  }))
}

export function* canonicalCatalogueSteps(
  loaded: LoadedCatalogue,
  revisions: Record<string, string>,
  rules: LoadedRules | null = null,
): CanonicalCatalogueSteps {
  const compiled: CanonicalDatasheet[] = []
  const issues: CanonicalCatalogueIssue[] = []
  for (const faction of loaded.factions) {
    for (const { entryId, read } of sourceSheetsOf(loaded, faction.id, rules)) {
      yield
      const source = read()
      if (!source) continue
      const sheet = canonicalSheet(loaded, faction, entryId, source, rules)
      compiled.push(sheet)
      issues.push(...issuesFor(sheet, source.definitionsPoints))
    }
  }
  const datasheets = holdsNoBsdataBooks(loaded) ? withVsRoutes(loaded, compiled) : compiled
  const canonicalRoutes = new Set(
    datasheets.flatMap((sheet) => (sheet.referenceRoute ? [`${sheet.referenceRoute.catalogueId}\0${sheet.referenceRoute.slug}`] : [])),
  )
  const keepCanonicalRoutes = (relationships: CanonicalDatasheet['attachments']) =>
    relationships.map((relationship) =>
      relationship.route && !canonicalRoutes.has(`${relationship.route.catalogueId}\0${relationship.route.slug}`)
        ? { ...relationship, route: null }
        : relationship,
    )
  const routedDatasheets = datasheets.map((sheet) => ({
    ...sheet,
    attachments: keepCanonicalRoutes(sheet.attachments),
    leaders: keepCanonicalRoutes(sheet.leaders),
    supporters: keepCanonicalRoutes(sheet.supporters),
  }))
  // The canonical catalogue is what pages, the API, agents, and search publish: rules text goes out as tokens.
  return canonicalCatalogueSchema.parse({
    format: CANONICAL_CATALOGUE_FORMAT,
    compilerVersion: CANONICAL_CATALOGUE_COMPILER_VERSION,
    revisions: Object.fromEntries(Object.entries(revisions).toSorted(([left], [right]) => compareText(left, right))),
    datasheets: routedDatasheets.toSorted(
      (left, right) => compareText(left.faction, right.faction) || compareText(left.name, right.name) || compareText(left.id, right.id),
    ),
    detachments: compileCanonicalDetachments(loaded, rules),
    ruleDocuments: compileCanonicalRuleDocuments(rules?.ruleDocuments ?? [], revisions.summaries ?? 'unknown'),
    issues: issues.toSorted(
      (left, right) =>
        compareText(left.catalogueId, right.catalogueId) || compareText(left.entryId, right.entryId) || compareText(left.path, right.path),
    ),
  })
}

export function compileCanonicalRuleDocuments(documents: readonly RuleDocument[], revision: string) {
  return documents
    .map((document) => ({ ...document, provenance: { summaries: { revision } } }))
    .toSorted((left, right) => compareText(left.title, right.title) || compareText(left.id, right.id))
}

export function canonicalCataloguePath(directory: string) {
  return path.join(directory, 'canonical', 'catalogue.json')
}

/** The rules a snapshot directory carries, read beside the catalogue already loaded from it. */
export const snapshotRules = (directory: string, loaded: LoadedCatalogue) =>
  loadRules(directory, {
    iconDirectory: path.join(directory, 'faction-icons'),
    catalogue: loaded,
  })

/**
 * A snapshot's reference catalogue: the compiled one it packages, or one compiled from its
 * sources, which is how a running instance reads the snapshot it serves.
 */
export function referenceCatalogue(directory: string, catalogue: () => LoadedCatalogue | null, rules: () => LoadedRules | null) {
  if (process.env.PRAETORIUM_LOCAL_DEV === 'true' && process.env.LOCAL_TEST_MODE !== 'true') {
    const local = process.env.LOCAL_CANONICAL_FILE ?? path.resolve('.output/canonical-catalogue.json')
    const candidate = currentCanonicalCatalogue(local)
    const revisions = readRevisions(directory)
    if (candidate && Object.entries(revisions).every(([source, revision]) => candidate.revisions[source] === revision)) return candidate
  }
  const packaged = loadCanonicalCatalogue(directory)
  if (packaged && !packaged.revisions.rules) return packaged
  const loaded = catalogue()
  return loaded ? compileCanonicalCatalogueFromSnapshot(loaded, rules(), directory) : null
}

export function editionCanonicalCataloguesPath(directory: string) {
  return path.join(directory, 'canonical', 'editions.json')
}

/** The rules editions compile, keyed as the edition loaders cache them; an entry from another format or compiler is left out. */
/** One packaged edition catalogue by the key it was written with, keeping none of the others the file holds. */
export function loadEditionCanonicalCatalogue(directory: string, key: string): CanonicalCatalogue | null {
  const file = editionCanonicalCataloguesPath(directory)
  if (!fs.existsSync(file)) return null
  const packaged = readSharedJson(file) as { catalogues?: Record<string, unknown> } | null
  const candidate = packaged?.catalogues?.[key]
  return candidate === undefined ? null : currentCandidate(candidate)
}

export function writeCanonicalCatalogue(directory: string, output = canonicalCataloguePath(directory), loaded = loadCatalogue(directory)) {
  if (!loaded) throw new Error('catalogue data is unavailable')
  const catalogue = compileCanonicalCatalogueFromSnapshot(loaded, snapshotRules(directory, loaded), directory)
  fs.mkdirSync(path.dirname(output), { recursive: true })
  replaceFileSync(output, (temporary) => fs.writeFileSync(temporary, `${JSON.stringify(catalogue, null, 2)}\n`))
  return catalogue
}

export function compileCanonicalCatalogueFromSnapshot(
  loaded: LoadedCatalogue,
  rules: LoadedRules | null,
  directory = catalogueDirectory(),
) {
  return completeSteps(canonicalCatalogueFromSnapshotSteps(loaded, rules, directory))
}

export function* canonicalCatalogueFromSnapshotSteps(
  loaded: LoadedCatalogue,
  rules: LoadedRules | null,
  directory = catalogueDirectory(),
): CanonicalCatalogueSteps {
  const revisions = readRevisions(directory)
  delete revisions.rules
  return yield* canonicalCatalogueSteps(loaded, revisions, rules)
}

export function readCanonicalCatalogue(file: string): CanonicalCatalogue {
  return canonicalCatalogueSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')))
}

export const loadCanonicalCatalogue = (directory = catalogueDirectory()) => currentCanonicalCatalogue(canonicalCataloguePath(directory))

/** Null for an artifact of another format or compiler, which older schemas may not parse; its snapshot is recompiled instead. */
function currentCanonicalCatalogue(file: string): CanonicalCatalogue | null {
  return fs.existsSync(file) ? currentCandidate(readSharedJson(file)) : null
}

function currentCandidate(candidate: unknown): CanonicalCatalogue | null {
  if (
    candidate &&
    typeof candidate === 'object' &&
    (('format' in candidate && candidate.format !== CANONICAL_CATALOGUE_FORMAT) ||
      ('compilerVersion' in candidate && candidate.compilerVersion !== CANONICAL_CATALOGUE_COMPILER_VERSION))
  ) {
    return null
  }
  return canonicalCatalogueSchema.parse(candidate)
}
