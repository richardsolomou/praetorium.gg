import fs from 'node:fs'
import path from 'node:path'
import { setImmediate as yieldToEventLoop } from 'node:timers/promises'
import { replaceFileSync } from './replaceFile'
import { z } from 'zod'
import { completeSteps, type Steps } from '../shared/steps'
import { profileBaseSize, structureDatasheetProfiles } from '../core/datasheetStructure'
import { compareText } from '../core/text'
import type {
  CanonicalCatalogue,
  CanonicalCatalogueIssue,
  CanonicalDatasheet,
  CanonicalDetachment,
  CanonicalFieldResolution,
  CanonicalSourceName,
} from '../contracts/catalogue'
import type { RuleDocument } from '../contracts/rules'
import { datasheetIn, vsCompositionOf } from '../shared/catalogue'
import { vsLoadoutOf } from '../shared/vsDataLoadout'
import { hasTextTokens } from '../core/sourceText'
import { catalogueDirectory, loadCatalogue } from './catalogueIndex'
import { datasheetsOf, isReferenceDatasheet, type LoadedCatalogue } from '../shared/catalogueIndex'
import { isOfferedDatasheetIn } from '../shared/catalogueUnit'
import { buildUnit } from '../core/roster'
import { DATACARDS_ATTRIBUTION } from '../shared/datacards'
import { datacardOf } from '../shared/datasheetJoin'
import { describeDatasheetAbilitiesWithContributions } from '../shared/datasheetDescriptions'
import { detachmentReference } from '../shared/detachmentReference'
import { factionsFor } from '../shared/factionReferences'
import { factionContentOf, factionDisplayName } from '../shared/factionNames'
import { loadRules } from './rules'
import { type LoadedRules } from '../shared/rules'
import { mfmAttribution, mfmCopyLabel, mfmCostRows } from '../shared/mfm'
import { readSharedJson } from './sharedJson'
import { readRevisions } from './catalogueSources'
import { mfmUnitFor, vsDataPriced } from '../shared/unitPoints'
import { vsCostRows } from '../shared/vsDataPoints'
import { costConditions } from '../core/datasheet'
import { vsDetachmentRecord, type VsDetachmentRecord } from '../shared/detachmentRecords'

export const CANONICAL_CATALOGUE_FORMAT = 'praetorium.canonical-catalogue.v1' as const
export const CANONICAL_CATALOGUE_COMPILER_VERSION = 67 as const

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
  wargearGroups: z.array(z.object({ instruction: z.string(), options: z.array(z.string()) })).optional(),
  baseSize: z.string().nullable(),
  transport: z.string().nullable(),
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
  leaders: z.array(relationshipSchema),
  supporters: z.array(relationshipSchema),
  keywordRules: z.array(z.object({ name: z.string(), description: z.string() })),
  provenance: z.object({
    definitions: z.object({ revision: z.string(), entryId: z.string() }),
    datacards: z.object({ revision: z.string(), resolution: z.enum(['external-reference', 'normalized-name']) }).nullable(),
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
      description: z.string().nullable(),
    }),
  ),
  keywordRules: z.array(z.object({ name: z.string(), description: z.string() })),
  attribution: z.string(),
  provenance: z.object({
    definitions: z.object({ revision: z.string(), detachmentId: z.string() }),
    datacards: z.object({ revision: z.string() }),
  }),
})

const issueSchema = z.object({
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
    z.literal(CANONICAL_CATALOGUE_COMPILER_VERSION),
  ]),
  revisions: z.record(z.string(), z.string()),
  datasheets: z.array(canonicalDatasheetSchema),
  detachments: z.array(canonicalDetachmentSchema).default([]),
  ruleDocuments: z.array(ruleDocumentSchema),
  issues: z.array(issueSchema),
})

type DetachmentLists = Pick<CanonicalDetachment, 'rules' | 'enhancements' | 'upgrades' | 'stratagems'>
/** A rule's name as matched across sources: its apostrophes, spacing and case, and an "(Upgrade)" or "(Aura)" mark, aside. */
const nameKey = (name: string) =>
  name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/\s*\((?:upgrade|aura)\)\s*$/, '')
    .replaceAll(/[’']/g, "'")
    .replaceAll(/[^a-z0-9']+/g, ' ')
    .trim()

/**
 * A Detachment's rules, Enhancements and Stratagems by its VS Data record (`vsDetachmentRecord`): which it has, and their ids
 * and names, with each card's text, points and type where a card prints it. A card the record does not list stays, so
 * nothing an agent read before goes until VS Data's record says so; the upgrades VS Data lists among its Enhancements stay
 * the cards' upgrades.
 */
export function withVsDetachmentRecord<T extends DetachmentLists>(detail: T, record: VsDetachmentRecord | null): T {
  if (!record) return detail
  // Until the display names settle (P12b), a name VS Data spells in other letter case or apostrophes only, as "KEYWORDS" or
  // "THE STAR CHILDREN’S BLESSINGS", keeps the card's.
  const spelling = (name: string) => name.toLowerCase().replaceAll('’', "'")
  const named = (card: { name: string } | undefined, ref: { name: string }) =>
    card && spelling(card.name) === spelling(ref.name) ? card.name : ref.name
  const claimed = new Set<object>()
  const claim = <Card extends { name: string; vsDataId?: string }>(cards: readonly Card[], ref: { id: string; name: string }) => {
    const card = cards.find((candidate) =>
      claimed.has(candidate) ? false : candidate.vsDataId ? candidate.vsDataId === ref.id : nameKey(candidate.name) === nameKey(ref.name),
    )
    if (card) claimed.add(card)
    return card
  }
  const unclaimed = <Card extends object>(cards: readonly Card[]) => cards.filter((card) => !claimed.has(card))
  const rules = record.rules.map((ref) => {
    const card = claim(detail.rules, ref)
    return card ? { ...card, name: named(card, ref), vsDataId: ref.id } : { name: ref.name, description: null, vsDataId: ref.id }
  })
  const upgrade = (ref: { id: string; name: string }) => Boolean(claim(detail.upgrades, ref))
  const enhancements = record.enhancements.flatMap((ref) => {
    if (upgrade(ref)) return []
    const card = claim(detail.enhancements, ref)
    return [
      card ? { ...card, name: named(card, ref), vsDataId: ref.id } : { name: ref.name, points: null, description: null, vsDataId: ref.id },
    ]
  })
  const stratagems = record.stratagems.map((ref) => {
    const card = detail.stratagems.find((candidate) => candidate.id === ref.id)
    if (card) claimed.add(card)
    return card
      ? { ...card, name: named(card, ref) }
      : { id: ref.id, name: ref.name, cp: ref.cp ?? null, type: null, phases: ref.phases ?? [], turn: ref.turn ?? null, description: null }
  })
  return {
    ...detail,
    rules: [...rules, ...unclaimed(detail.rules)],
    enhancements: [...enhancements, ...unclaimed(detail.enhancements)].toSorted((left, right) => left.name.localeCompare(right.name)),
    stratagems: [...stratagems, ...unclaimed(detail.stratagems)],
  }
}

export function compileCanonicalDetachments(
  loaded: LoadedCatalogue,
  revisions: Record<string, string>,
  rules: LoadedRules | null,
): CanonicalDetachment[] {
  if (!rules) return []
  return factionsFor(loaded, rules)
    .factions.flatMap((faction) =>
      faction.detachments.flatMap((detachment) => {
        if (!faction.referenceDetachmentIds.includes(detachment.id)) return []
        const reference = detachmentReference(loaded, rules, faction.id, detachment.slug)
        if (!reference) return []
        // Agents read which rules, Enhancements and Stratagems the Detachment has from VS Data's record, by id.
        const detail = withVsDetachmentRecord(reference, vsDetachmentRecord(loaded, rules, detachment.id))
        return [
          {
            ...detail,
            catalogueId: faction.id,
            faction: faction.displayName,
            factionSlug: faction.slug,
            id: detachment.id,
            slug: detachment.slug,
            provenance: {
              definitions: { revision: revisions.definitions ?? loaded.index.revision, detachmentId: detachment.id },
              datacards: { revision: revisions.datacards ?? 'unknown' },
            },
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

const sourceOrUnresolved = (source: CanonicalSourceName | null, fallback = false) =>
  source ? resolution([source], fallback ? 'fallback' : 'single-source') : resolution([], 'unresolved')

const uniqueSources = (sources: readonly CanonicalSourceName[]) => [...new Set(sources)]

function singleUnqualifiedPoint(costs: readonly CanonicalDatasheet['costs'][number][]) {
  const unqualified = costs.filter((cost) => !costConditions(cost).length)
  if (unqualified.length !== 1 || !/^\d+$/.test(unqualified[0]!.cost)) return null
  return Number(unqualified[0]!.cost)
}

function issuesFor(
  sheet: CanonicalDatasheet,
  joined: ReturnType<typeof datacardOf>,
  definitionsPoints: number | null,
): CanonicalCatalogueIssue[] {
  const issues: CanonicalCatalogueIssue[] = []
  if (!joined) {
    issues.push({
      kind: 'missing-source-record',
      severity: 'warning',
      catalogueId: sheet.catalogueId,
      entryId: sheet.id,
      path: '/provenance/datacards',
      message: `${sheet.name} has no matching Game Datacards record`,
    })
  } else {
    issues.push({
      kind: 'source-name-fallback',
      severity: 'notice',
      catalogueId: sheet.catalogueId,
      entryId: sheet.id,
      path: '/provenance/datacards',
      message: `${sheet.name} joins Game Datacards by normalized name`,
    })
  }
  if (sheet.points !== null && definitionsPoints !== null && sheet.points !== definitionsPoints) {
    issues.push({
      kind: 'source-field-conflict',
      severity: 'warning',
      catalogueId: sheet.catalogueId,
      entryId: sheet.id,
      path: '/points',
      message: `${sheet.name} uses Game Datacards ${sheet.points} points for reference display over BSData ${definitionsPoints}`,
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

export function* canonicalCatalogueSteps(
  loaded: LoadedCatalogue,
  revisions: Record<string, string>,
  rules: LoadedRules | null = null,
): CanonicalCatalogueSteps {
  const datasheets: CanonicalDatasheet[] = []
  const issues: CanonicalCatalogueIssue[] = []
  for (const faction of loaded.factions) {
    for (const entryId of datasheetsOf(loaded.index, faction.id)) {
      yield
      const entry = loaded.index.definitions.get(entryId)
      if (!entry || !isOfferedDatasheetIn(loaded, faction.id, entryId, entry, true) || !isReferenceDatasheet(loaded, faction.id, entryId))
        continue
      const projected = datasheetIn(loaded, faction.id, entryId)
      if (!projected) continue
      const joined = datacardOf(loaded, faction.id, entryId)
      const description = describeDatasheetAbilitiesWithContributions(loaded, faction.id, projected, rules, { reference: true })
      if (!description) continue
      const { datasheet: described, contributions: abilityContributions } = description
      // VS Data types every base an official source prints; BSData's profile stands in for the Warhammer Legends ones
      // no source prints, until VS Data or a decision covers them (#2009).
      const vsDataBaseSize = described.baseSize
      const baseSize = vsDataBaseSize || profileBaseSize(described.profiles)
      // Count lines VS Data fields; a card's lines are its own words, published only as tokens, so they say nothing here.
      const vsComposition = vsCompositionOf(loaded, faction.id, entryId)
      // The loadout in the reference page's words, from VS Data, where it covers the card's (`vsLoadoutOf`).
      const vsLoadout = vsLoadoutOf(loaded, faction.id, entryId, joined?.details ?? null)
      const cardsComposition = vsComposition ? [] : described.composition.filter((line) => !hasTextTokens(line))
      const cardsCosts = described.costs
      const mfmUnit = mfmUnitFor(loaded, faction.id, entryId)
      // Most Legends units have no field manual or card price, so the catalogue's own price for the smallest unit stands in.
      const smallest = buildUnit(entryId, loaded.index, undefined, undefined, { primaryCatalogueId: faction.id, mustering: true })?.size
        .models
      const definitionCosts =
        described.points === null || smallest === undefined
          ? []
          : [{ models: String(smallest), cost: String(described.points), keyword: null, faction: null, detachment: null }]
      const pricedCosts = mfmUnit ? mfmCostRows(mfmUnit) : cardsCosts.length ? cardsCosts : definitionCosts
      // VS Data's rows for other armies and Detachments print too, labelled, beside the one its own list pays.
      const vsDataCosts = vsDataPriced(loaded, faction.id, entryId)
        ? vsCostRows(loaded.vsPoints, faction.id, entryId)?.map((row) => (row.copies ? { ...row, copies: mfmCopyLabel(row.copies) } : row))
        : undefined
      const sourceCosts = vsDataCosts ?? pricedCosts
      const costSource: CanonicalSourceName = mfmUnit
        ? vsDataPriced(loaded, faction.id, entryId)
          ? 'summaries'
          : 'points'
        : cardsCosts.length
          ? 'datacards'
          : 'definitions'
      const costPoint = singleUnqualifiedPoint(pricedCosts)
      const points = sourceCosts.length ? costPoint : described.points
      const usesDatacards = Boolean(
        cardsComposition.length ||
        cardsCosts.length ||
        (described.loadout && !vsLoadout) ||
        described.transport ||
        joined?.details.wargear.length ||
        joined?.details.wargearGroups?.length ||
        abilityContributions.datacards,
      )
      const attribution =
        [
          usesDatacards || abilityContributions.rules
            ? (factionContentOf(loaded, faction.name)?.attribution ?? DATACARDS_ATTRIBUTION)
            : null,
          mfmUnit && !vsDataPriced(loaded, faction.id, entryId) ? mfmAttribution(loaded.mfm) : null,
        ]
          .filter(Boolean)
          .join('. ') || null
      const abilitySources = uniqueSources([
        'definitions',
        ...(abilityContributions.datacards || abilityContributions.rules ? (['datacards'] as const) : []),
      ])
      const costsResolution = sourceOrUnresolved(sourceCosts.length ? costSource : null)
      const pointSources = uniqueSources([
        ...(described.points === null ? [] : (['definitions'] as const)),
        ...(sourceCosts.length ? ([costSource] as const) : []),
      ])
      const pointsResolution = !sourceCosts.length
        ? sourceOrUnresolved(described.points === null ? null : 'definitions')
        : costPoint === null
          ? resolution(pointSources, 'unresolved')
          : described.points === null
            ? sourceOrUnresolved(costSource)
            : resolution(pointSources, described.points === costPoint ? 'sources-agree' : 'source-priority')
      const sheet: CanonicalDatasheet = {
        ...described,
        catalogueId: faction.id,
        faction: factionDisplayName(faction.name, rules?.factionNames),
        attribution: attribution || null,
        points,
        profiles: structureDatasheetProfiles(described.profiles),
        baseSize,
        composition: vsComposition ?? cardsComposition,
        loadout: vsLoadout ?? described.loadout,
        costs: sourceCosts,
        provenance: {
          definitions: { revision: revisions.definitions ?? loaded.index.revision, entryId },
          datacards: joined
            ? {
                revision: revisions.datacards ?? 'unknown',
                resolution: 'normalized-name',
              }
            : null,
          rules: null,
          fields: {
            identity: sourceOrUnresolved('definitions'),
            points: pointsResolution,
            keywords: sourceOrUnresolved('definitions'),
            profiles: sourceOrUnresolved('definitions'),
            abilities: resolution(abilitySources, abilitySources.length > 1 ? 'merged' : 'single-source'),
            composition: sourceOrUnresolved(vsComposition?.length ? 'summaries' : cardsComposition.length ? 'datacards' : null),
            loadout: sourceOrUnresolved(vsLoadout ? 'summaries' : joined && described.loadout ? 'datacards' : null),
            wargear: sourceOrUnresolved(joined?.details.wargear.length ? 'datacards' : 'definitions', !joined?.details.wargear.length),
            baseSize: sourceOrUnresolved(vsDataBaseSize ? 'summaries' : baseSize ? 'definitions' : null),
            transport: sourceOrUnresolved(joined && described.transport ? 'datacards' : null),
            costs: costsResolution,
            relationships: sourceOrUnresolved('definitions'),
          },
        },
      }
      datasheets.push(sheet)
      issues.push(...issuesFor(sheet, joined, described.points))
    }
  }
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
    detachments: compileCanonicalDetachments(loaded, revisions, rules),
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

export function writeCanonicalCatalogue(directory: string, output = canonicalCataloguePath(directory)) {
  const loaded = loadCatalogue(directory)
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
