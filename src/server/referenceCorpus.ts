import { stratagemWindowsLabel } from '../core/reminders'
import { costConditions } from '../core/datasheet'
import { armyKeywords, withArmyRuleKeywords } from '../core/armyRuleKeywords'
import { createHash } from 'node:crypto'
import { currentMissionId } from '../core/legacyIds'
import { currentRulePage } from '../core/legacyRuleIds'
import { awardsOnce } from '../core/scoring'
import { hasTextTokens } from '../core/sourceText'
import type { CanonicalCatalogue, CanonicalDatasheet, CanonicalDetachment } from '../contracts/catalogue'
import { catalogueEditionId } from '../core/catalogueEdition'
import { isFull, type ServingCatalogue, withVersionRecords } from './referenceLookups'
import {
  DISPOSITION_PACK_SECTION,
  type ReferenceDocument,
  type ReferenceSection,
  type ServedRuleProvenance,
  type ServedRuleSummary,
} from '../contracts/reference'
import type { RuleEntry } from '../contracts/rules'
import { VS_DATA_ATTRIBUTION } from '../shared/vsData'
import { routeSlug } from '../core/slug'
import { factionByVsName } from '../shared/factionNames'
import { byId, remember } from '../core/collections'
import type { MissionSelectionKind } from '../core/missionSelections'
import { compileCanonicalDetachments, completeStepsCooperatively } from './canonicalCatalogue'
import type { LoadedCatalogue } from '../shared/catalogueIndex'
import { withEnhancementBearers } from '../shared/detachmentRecords'
import { enhancementTakenBy } from '../core/vsDataRoster'
import { dispositionMatchups, gameReferencesFor } from '../shared/gameReferences'
import { detachmentsOffering, type DispositionFaction } from '../shared/factionReferences'
import type { LoadedRules } from '../shared/rules'
import { KOTC_MATCHUP_ID, type MissionObjective } from '../contracts/terrain'
import { referenceText } from './referenceText'
import { factionArmyRuleAnchor, factionReferenceHref, type ReferenceFaction } from '../core/factionReferenceRoute'
import { completeSteps, type Steps } from '../shared/steps'
import { ruleSummaryBlocks, type RuleSummaryCitation } from '../contracts/rules'
import type { VsDataSummaries } from './vsDataSummaries'
import {
  awardSummary,
  datasheetSummaries,
  detachmentSummaries,
  type RecordSummary,
  type RuleSummaryFinder,
  ruleSummaryFinder,
  servedRuleSummary,
} from './referenceSummaries'

export type ReferenceSources = {
  /** The reference the corpus keeps, which keys its cache. */
  canonicalCatalogue: () => ServingCatalogue | null
  /**
   * The same reference with every record in full, read only while the corpus builds; required when the kept one holds
   * lookups, as the server's combined reference does.
   */
  fullCatalogue?: () => CanonicalCatalogue | null
  /** A rules version's own reference, read without loading or keeping the version, for the records its lookups stand for. */
  versionReference?: (editionId: string) => CanonicalCatalogue | null
  catalogue: () => LoadedCatalogue | null
  rules: () => LoadedRules | null
  /**
   * The default rules' reference, which holds the pages a record of another rules version can open; needed when the corpus
   * is built from that version's own reference, which holds none of them.
   */
  baseCatalogue?: () => ServingCatalogue | null
  /**
   * Each faction's route and detachments, which file detachments under their pages and say which offer a force disposition,
   * and the VS Data faction it plays, which an agent can name it by.
   */
  factions?: readonly (ReferenceFaction &
    DispositionFaction & {
      vsFaction?: { id: string; name: string } | null
      isDefault?: boolean
      /** The army rules its page lists (`vsArmyRules`), a parent faction's among them, each a document of its own. */
      armyRules?: readonly { name: string; description: string; vsDataId?: string }[]
    })[]
  /** The VS Data summaries the pages show, which stand in for the words they withhold. */
  summaries?: VsDataSummaries | null
}

/**
 * A reference document by its id, or by the id it had when it named a mission, deployment or layout by its Game Datacards
 * ID, or a rule's document by the Game Datacards id that document had, so every surface answers an old id alike.
 */
export function referenceDocument(corpus: Pick<ReferenceCorpus, 'byId'>, id: string) {
  const at = id.lastIndexOf(':')
  return (
    corpus.byId.get(id) ?? corpus.byId.get(`${id.slice(0, at + 1)}${currentMissionId(id.slice(at + 1))}`) ?? formerRuleDocument(corpus, id)
  )
}

/** A `rule:` id naming its document by the Game Datacards id it had (`rule-pages.json`), by the document's slug now. */
function formerRuleDocument(corpus: Pick<ReferenceCorpus, 'byId'>, id: string) {
  const [kind, document, ...anchor] = id.split(':')
  if (kind !== 'rule' || !document || !anchor.length) return undefined
  // Only a legacy document's mapping names a document; a section's (`document/section`) or an unmapped id names none.
  const slug = currentRulePage(document)
  return slug === document || slug.includes('/') ? undefined : corpus.byId.get(`rule:${slug}:${anchor.join(':')}`)
}

export type ReferenceCorpus = {
  /** Read a reader's full records through `versionRecords`: of a rules version that loads on demand it keeps only lookups. */
  catalogue: ServingCatalogue
  versionReference?: ReferenceSources['versionReference']
  documents: ReferenceDocument[]
  byId: ReadonlyMap<string, ReferenceDocument>
  revision: string
  /** The summaries its sections show, which its records' data shows the same way. */
  summaries: RuleSummaryFinder
  /** The factions it was built with, which answer to their VS Data faction's names. */
  factions?: ReferenceSources['factions']
  /** A Detachment with who may take each of its Enhancements, by the rules version it was built with (`withEnhancementBearers`). */
  bearers?: EnhancementBearers
  /**
   * The army rule documents that repeat another faction's of the same rules version, as each Space Marine chapter's
   * Combat Doctrines repeats the Space Marines': a search naming no faction finds only that one.
   */
  repeatedArmyRules?: ReadonlySet<string>
}

export type EnhancementBearers = (detachment: CanonicalDetachment) => CanonicalDetachment

/**
 * The summaries that stand in for a corpus's withheld words, who may take each Enhancement, and the VS Data revision a
 * record that reads VS Data names.
 */
type CorpusFiles = { summaries: RuleSummaryFinder; bearers: EnhancementBearers; vsData: Record<string, string> }
type CachedCorpus = {
  catalogue: LoadedCatalogue | null
  rules: LoadedRules | null
  factions: ReferenceSources['factions']
  summaries: ReferenceSources['summaries']
  base: ServingCatalogue | null
  corpus: ReferenceCorpus
}
const corpora = new WeakMap<ServingCatalogue, CachedCorpus>()

const isCurrent = (cached: CachedCorpus, sources: ReferenceSources, loaded: LoadedCatalogue | null, rules: LoadedRules | null) =>
  cached.catalogue === loaded &&
  cached.rules === rules &&
  cached.factions === sources.factions &&
  cached.summaries === sources.summaries &&
  cached.base === (sources.baseCatalogue?.() ?? null)

export const referenceCorpusFor = (sources: ReferenceSources) => completeSteps(referenceCorpusSteps(sources))

/** `canonical` with every record in full, as its sources give it or, when it holds no lookups, itself. */
function completeCatalogue(sources: ReferenceSources, canonical: ServingCatalogue): CanonicalCatalogue {
  const full = sources.fullCatalogue?.()
  if (full) return full
  const datasheets = canonical.datasheets.filter(isFull)
  const detachments = canonical.detachments.filter(isFull)
  if (datasheets.length < canonical.datasheets.length || detachments.length < canonical.detachments.length)
    throw new Error('A reference that holds lookups needs its full catalogue to build a corpus')
  return { ...canonical, datasheets, detachments }
}

let recentRecords: { catalogue: ServingCatalogue; editionId: string | null; records: ReturnType<typeof withVersionRecords> } | undefined

/**
 * The full datasheets and Detachments a reader of `catalogueId` can pick, in the corpus's order: every record it holds in
 * full and, where `catalogueId` reads a rules version it keeps only lookups of, that version's own records in their place.
 * Records of other such versions are left out, which no reader of `catalogueId` picks.
 */
export function versionRecords(corpus: Pick<ReferenceCorpus, 'catalogue' | 'versionReference'>, catalogueId: string) {
  const editionId = catalogueEditionId(catalogueId)
  if (recentRecords?.catalogue === corpus.catalogue && recentRecords.editionId === editionId) return recentRecords.records
  const isVersion = (id: string) => editionId !== null && catalogueEditionId(id) === editionId
  const held = [...corpus.catalogue.datasheets, ...corpus.catalogue.detachments].some(
    (record) => !isFull(record) && isVersion(record.catalogueId),
  )
  const records = withVersionRecords(corpus.catalogue, held && editionId ? (corpus.versionReference?.(editionId) ?? null) : null, isVersion)
  // A reader asks up to three times in one synchronous read, as `list_units` does; each peek reads and verifies the
  // version's file, so the records last until that read ends and are kept no longer.
  if (!recentRecords) setImmediate(() => (recentRecords = undefined))
  recentRecords = { catalogue: corpus.catalogue, editionId, records }
  return records
}

const building = new WeakMap<ServingCatalogue, Promise<ReferenceCorpus | null>>()

/** Builds a corpus between other requests, sharing one build among concurrent reads of it. */
export async function referenceCorpusCooperatively(sources: ReferenceSources): Promise<ReferenceCorpus | null> {
  const canonical = sources.canonicalCatalogue()
  if (!canonical) return null
  const loaded = sources.catalogue()
  const rules = sources.rules()
  const cached = corpora.get(canonical)
  if (cached && isCurrent(cached, sources, loaded, rules)) return cached.corpus
  // Read once, so a catalogue published mid-build doesn't mix into the corpus kept under this one.
  const held = { ...sources, canonicalCatalogue: () => canonical, catalogue: () => loaded, rules: () => rules }
  return remember(building, canonical, async () => {
    try {
      const full = completeCatalogue(sources, canonical)
      const built = { ...held, fullCatalogue: () => full }
      return await completeStepsCooperatively(referenceCorpusSteps(built))
    } finally {
      building.delete(canonical)
    }
  })
}

/** How many entries of a list are hashed between two steps: a few milliseconds' work. */
const ENTRIES_PER_STEP = 100

/** `hash('sha256', JSON.stringify(value))` of a plain object, its lists and the lists its plain objects hold read in parts. */
export function* jsonHashSteps(value: object): Steps<string> {
  const digest = createHash('sha256')
  function* add(part: object): Steps<void> {
    if (Array.isArray(part)) {
      digest.update('[')
      for (let at = 0; at < part.length; at += ENTRIES_PER_STEP) {
        digest.update(`${at ? ',' : ''}${JSON.stringify(part.slice(at, at + ENTRIES_PER_STEP)).slice(1, -1)}`)
        yield
      }
      digest.update(']')
      return
    }
    digest.update('{')
    let first = true
    for (const [key, held] of Object.entries(part) as [string, unknown][]) {
      if (held === undefined) continue
      digest.update(`${first ? '' : ','}${JSON.stringify(key)}:`)
      first = false
      if (held && typeof held === 'object') yield* add(held)
      else digest.update(JSON.stringify(held))
    }
    digest.update('}')
  }
  yield* add(value)
  return digest.digest('hex')
}

function* referenceCorpusSteps(sources: ReferenceSources): Steps<ReferenceCorpus | null> {
  const canonical = sources.canonicalCatalogue()
  if (!canonical) return null
  const loaded = sources.catalogue()
  const rules = sources.rules()
  const files: CorpusFiles = {
    summaries: ruleSummaryFinder(sources.summaries ?? null),
    bearers: (detachment) => (loaded ? withEnhancementBearers(loaded, detachment) : detachment),
    vsData: definedRevisions({ summaries: canonical.revisions.summaries }),
  }
  const cached = corpora.get(canonical)
  if (cached && isCurrent(cached, sources, loaded, rules)) return cached.corpus
  const compiled = canonical.detachments.length || !loaded || !rules ? null : compileCanonicalDetachments(loaded, rules)
  const full = completeCatalogue(sources, canonical)
  // Documents and the revision read every record in full; the corpus keeps the reference it was given.
  const catalogue = compiled ? { ...full, detachments: compiled } : full
  const kept = compiled ? { ...canonical, detachments: compiled } : canonical
  const pageFor = referencePages(sources.factions ?? [], [catalogue, sources.baseCatalogue?.() ?? null])
  const unsorted: ReferenceDocument[] = []
  const armies = new Map<string, ReadonlySet<string>>()
  const armyOf = (catalogueId: string) =>
    remember(armies, catalogueId, () => armyKeywords(catalogue.datasheets.filter((sheet) => sheet.catalogueId === catalogueId)))
  for (const sheet of catalogue.datasheets) {
    const route = datasheetRoute(sheet)
    const marked = withArmyRuleKeywords(sheet, armyOf(sheet.catalogueId))
    unsorted.push(datasheetDocument(files, marked, pageFor(route.catalogueId, 'datasheets', route.slug)))
    yield
  }
  for (const detachment of catalogue.detachments) {
    unsorted.push(detachmentDocument(files, detachment, pageFor(detachment.factionSlug, 'detachments', detachment.slug)))
    yield
  }
  const armyRules = armyRuleDocuments(files, sources.factions ?? [], catalogue)
  unsorted.push(...armyRules.documents)
  yield
  if (rules) {
    const references = gameReferencesFor(rules)
    // A VS Data faction under the name its catalogue gives it, which search's faction filter compares documents by.
    const factionCalled = (vsName: string) => {
      const playing = factionByVsName(vsName, sources.factions ?? [])
      return (playing && catalogue.datasheets.find((sheet) => sheet.catalogueId === playing.id)?.faction) ?? null
    }
    unsorted.push(...gameReferenceDocuments(files, references, rules, catalogue.revisions, factionCalled))
    for (const disposition of references.dispositions) {
      unsorted.push(dispositionDocument(references, disposition, sources.factions ?? [], catalogue.revisions))
      yield
    }
  }
  yield
  for (const document of catalogue.ruleDocuments) {
    unsorted.push(...ruleDocuments(files, document))
    yield
  }
  const documents = unsorted.toSorted(
    (left, right) => left.kind.localeCompare(right.kind) || left.title.localeCompare(right.title) || left.id.localeCompare(right.id),
  )
  yield
  const revision = yield* jsonHashSteps({ catalogue, documents })
  yield
  const ids = new Map(byId(documents))
  // A rule addressed before VS Data outlined the documents keeps answering to the id it had then.
  for (const document of catalogue.ruleDocuments)
    for (const entry of document.sections.flatMap((section) => section.entries))
      for (const former of entry.formerAnchors) {
        const found = ids.get(`rule:${document.slug}:${entry.anchor}`)
        if (found && !ids.has(`rule:${document.slug}:${former}`)) ids.set(`rule:${document.slug}:${former}`, found)
      }
  const corpus = {
    catalogue: kept,
    versionReference: sources.versionReference,
    documents,
    byId: ids as ReadonlyMap<string, ReferenceDocument>,
    revision,
    summaries: files.summaries,
    factions: sources.factions,
    bearers: files.bearers,
    repeatedArmyRules: armyRules.repeated,
  }
  corpora.set(canonical, {
    catalogue: loaded,
    rules,
    factions: sources.factions,
    summaries: sources.summaries,
    base: sources.baseCatalogue?.() ?? null,
    corpus,
  })
  return corpus
}

type GameReferences = ReturnType<typeof gameReferencesFor>
type GameReferencePack = GameReferences['packs'][number]

function gameReferenceDocuments(
  files: CorpusFiles,
  references: GameReferences,
  rules: LoadedRules,
  revisions: CanonicalCatalogue['revisions'],
  factionCalled: (vsName: string) => string | null,
): ReferenceDocument[] {
  return [
    ...references.packs.flatMap((pack) => missionDocuments(files, pack, references, revisions)),
    ...references.detachmentPacks.flatMap((pack) => detachmentPackDocuments(files, pack, revisions, factionCalled)),
    ...secondaryDocuments(files, references, revisions),
    ...deploymentDocuments(references, rules, revisions),
    ...terrainDocuments(references, rules, revisions),
  ]
}

function missionDocuments(
  files: CorpusFiles,
  pack: GameReferencePack,
  references: GameReferences,
  revisions: CanonicalCatalogue['revisions'],
): ReferenceDocument[] {
  const url = `/missions/${pack.id}`
  const metadata = {
    kind: 'mission' as const,
    faction: null,
    revisions: missionRevisions(revisions),
    attribution: [VS_DATA_ATTRIBUTION],
  }
  const matrix = section(
    url,
    'matrix',
    'Force disposition mission matrix',
    pack.missions.flatMap((mission) =>
      mission.matchups.map(([you, opponent]) => `${you?.name ?? 'Unknown'} vs ${opponent?.name ?? 'Unknown'}: ${mission.name}`),
    ),
  )
  const dispositions = section(
    url,
    'force-dispositions',
    'Force dispositions',
    references.dispositions.flatMap((disposition) => [disposition.name, disposition.text]),
  )
  const limits = section(url, 'mission-limits', 'Mission limits', [
    pack.fixedSecondaryCap === null ? null : `Each fixed secondary mission can score at most ${pack.fixedSecondaryCap} VP.`,
    ...pack.missions.flatMap((mission) => [
      mission.roundCap === null ? null : `${mission.name}: at most ${mission.roundCap} primary VP per battle round.`,
      mission.gameCap === null ? null : `${mission.name}: at most ${mission.gameCap} primary VP per game.`,
      mission.secondaryRoundCap === null ? null : `${mission.name}: at most ${mission.secondaryRoundCap} secondary VP per battle round.`,
      mission.secondaryGameCap === null ? null : `${mission.name}: at most ${mission.secondaryGameCap} secondary VP per game.`,
    ]),
  ])
  const twists = pack.twists.map((twist) =>
    section(
      url,
      `twist-${twist.id}`,
      twist.name,
      [`A mission twist${twist.changesPrimary ? ' that changes the primary missions' : ''}.`],
      files.summaries.mission('mission-twist', twist.id),
    ),
  )
  return [
    {
      ...metadata,
      id: `mission-pack:${pack.id}`,
      title: pack.name,
      url,
      sections: present([matrix, dispositions, limits, ...twists]),
    },
    ...pack.missions.map((mission) => {
      const [you, opponent] = mission.matchups[0] ?? []
      const missionUrl = you && opponent ? `/missions/${pack.id}/matchups/${you.id}/${opponent.id}` : url
      return {
        ...metadata,
        id: `mission:${pack.id}:${mission.id}`,
        title: mission.name,
        url: `${missionUrl}#mission-${mission.id}`,
        sections: present([
          section(
            missionUrl,
            `mission-${mission.id}`,
            mission.name,
            missionReferenceLines(mission),
            missionCardSummary(files.summaries, mission.card),
          ),
        ]),
      }
    }),
  ]
}

/** A pack whose primaries go by Detachment, as Combat Patrol: one document for the pack, and one for each primary. */
function detachmentPackDocuments(
  files: CorpusFiles,
  pack: GameReferences['detachmentPacks'][number],
  revisions: CanonicalCatalogue['revisions'],
  factionCalled: (vsName: string) => string | null,
): ReferenceDocument[] {
  const url = `/missions/${pack.id}`
  const metadata = { kind: 'mission' as const, faction: null, revisions: missionRevisions(revisions), attribution: [VS_DATA_ATTRIBUTION] }
  const primaries = pack.primaries.map((primary) =>
    section(
      url,
      `primary-${primary.key}`,
      primary.name,
      [
        primary.faction ? `Faction: ${primary.faction.name}` : null,
        primary.detachment.name ? `Detachment: ${primary.detachment.name}` : null,
        ...missionCardLines(primary),
      ],
      missionCardSummary(files.summaries, primary),
    ),
  )
  return [
    {
      ...metadata,
      id: `mission-pack:${pack.id}`,
      title: pack.name,
      url,
      sections: present([
        section(
          url,
          'primaries',
          'Primary missions by Detachment',
          pack.primaries.map((primary) => `${primary.detachment.name ?? primary.faction?.name ?? primary.detachment.id}: ${primary.name}`),
        ),
      ]),
    },
    ...pack.primaries.map((primary, index) => ({
      ...metadata,
      id: `mission:${pack.id}:${primary.key}`,
      title: primary.name,
      // Each primary belongs to its Detachment's faction, so a search narrowed to that faction finds it; the pack spans all.
      faction: primary.faction && factionCalled(primary.faction.name),
      url: `${url}#primary-${primary.key}`,
      sections: present([primaries[index] ?? null]),
    })),
  ]
}

function secondaryDocuments(
  files: CorpusFiles,
  references: GameReferences,
  revisions: CanonicalCatalogue['revisions'],
): ReferenceDocument[] {
  const pack = references.packs[0]
  if (!pack) return []
  return references.secondaries.map((card) => {
    const url = `/missions/${pack.id}/secondaries/${card.slug}`
    return {
      id: `mission:secondary:${card.key}`,
      kind: 'mission',
      title: card.name,
      faction: null,
      url,
      revisions: missionRevisions(revisions),
      attribution: [VS_DATA_ATTRIBUTION],
      sections: present([
        section(url, `secondary-${card.key}`, card.name, missionCardLines(card), missionCardSummary(files.summaries, card)),
      ]),
    }
  })
}

function objectiveLines(objectives: readonly MissionObjective[] | null | undefined): string[] {
  if (objectives === undefined) return []
  if (!objectives) return ['Layout objective set unavailable.']
  return [
    'Objective coordinates are measured from the top-left corner of the board.',
    ...objectives.map(({ position, ...marker }) => {
      const role = marker.type === 'central' ? 'Central' : `${marker.type === 'home' ? 'Home' : 'Expansion'} (${marker.player})`
      return `- ${role} at (${position.x}, ${position.y}) inches.`
    }),
  ]
}

function deploymentDocuments(
  references: GameReferences,
  rules: LoadedRules,
  revisions: CanonicalCatalogue['revisions'],
): ReferenceDocument[] {
  return rules.deployments.map((deployment) => {
    const layouts = rules.terrainLayouts.filter((candidate) => candidate.deploymentId === deployment.id)
    const [layout] = layouts
    const objectiveLayouts = layouts.filter((candidate) => candidate.objectives !== undefined)
    const pageUrl = layout ? terrainUrl(references, layout.matchupId, layout.id).split('#')[0]! : '/missions'
    const url = `${pageUrl}#deployment-${deployment.id}`
    return {
      id: `deployment:${deployment.id}`,
      kind: 'deployment',
      title: deployment.name,
      faction: null,
      url,
      ...battlefieldSources(revisions, layout?.matchupId),
      sections: present([
        section(pageUrl, `deployment-${deployment.id}`, deployment.name, [
          deployment.description,
          ...deployment.zones.map((zone) => `${zone.name} (${zone.player}): ${zone.points.length} boundary points.`),
          ...(objectiveLayouts.length
            ? objectiveLayouts.flatMap((candidate) => [`### ${candidate.name}`, ...objectiveLines(candidate.objectives)])
            : [`${deployment.objectives.length} objective markers.`]),
        ]),
      ]),
    }
  })
}

function terrainDocuments(references: GameReferences, rules: LoadedRules, revisions: CanonicalCatalogue['revisions']): ReferenceDocument[] {
  const deployments = byId(rules.deployments)
  return rules.terrainLayouts.map((layout) => {
    const url = terrainUrl(references, layout.matchupId, layout.id)
    const matchup = matchupFor(references, layout.matchupId)
    return {
      id: `terrain:${layout.id}`,
      kind: 'terrain',
      title: layout.name,
      faction: null,
      url,
      ...battlefieldSources(revisions, layout.matchupId),
      sections: present([
        section(url.split('#')[0]!, `terrain-${layout.id}`, layout.name, [
          layout.description,
          matchup ? `Matchup: ${matchup.you.name} vs ${matchup.opponent.name}` : null,
          layout.variant === null ? null : `Variant: ${layout.variant}`,
          layout.deploymentId ? `Deployment: ${deployments.get(layout.deploymentId)?.name ?? layout.deploymentId}` : null,
          ...layout.pieces.map(
            (piece) => `${piece.name}: ${piece.type} at ${piece.position.x}, ${piece.position.y}; rotation ${piece.rotation} degrees.`,
          ),
          layout.geometry ? `${layout.geometry.areas.length} exact terrain areas are available from the structured record.` : null,
          ...objectiveLines(layout.objectives),
        ]),
      ]),
    }
  })
}

function dispositionDocument(
  references: GameReferences,
  disposition: GameReferences['dispositions'][number],
  factions: readonly DispositionFaction[],
  revisions: CanonicalCatalogue['revisions'],
): ReferenceDocument {
  const url = `/force-dispositions/${disposition.id}`
  return {
    id: `disposition:${disposition.id}`,
    kind: 'disposition',
    title: disposition.name,
    faction: null,
    url,
    revisions: missionRevisions(revisions),
    attribution: [VS_DATA_ATTRIBUTION],
    sections: present([
      section(url, 'summary', 'Summary', [disposition.text]),
      ...dispositionMatchups(references, disposition.id).map(({ pack, matchups }) =>
        section(
          url,
          `${DISPOSITION_PACK_SECTION}${pack.id}`,
          `Primary missions: ${pack.name}`,
          matchups.map(({ opponent, mission }) => `vs ${opponent.name}: ${mission.name}`),
        ),
      ),
      section(
        url,
        'detachments',
        'Detachments',
        detachmentsOffering(factions, disposition.id).flatMap((faction) =>
          faction.detachments.map(
            (detachment) => `${faction.displayName}: ${detachment.name}${detachment.points === null ? '' : ` (${detachment.points} DP)`}`,
          ),
        ),
      ),
    ]),
  }
}

function missionRevisions(revisions: CanonicalCatalogue['revisions']) {
  return definedRevisions({ summaries: revisions.summaries })
}

/**
 * A battlefield's sources: VS Data's, whose terrain records are drawn from the publisher's battlefield maps. King of the
 * Colosseum arenas are measured from their publishers' diagrams, which the terrain dialog links.
 */
function battlefieldSources(revisions: CanonicalCatalogue['revisions'], matchupId: string | undefined) {
  return {
    revisions: missionRevisions(revisions),
    attribution:
      matchupId === KOTC_MATCHUP_ID
        ? [VS_DATA_ATTRIBUTION, 'Battlefield diagrams from Play On Tabletop and Frontline Gaming']
        : [VS_DATA_ATTRIBUTION],
  }
}

/**
 * The revisions an answer publishes: every source's but the upstream catalogue's and datacards', which answers stopped
 * naming once the reference compiled from VS Data. The catalogue keeps them, as its snapshot pins them.
 */
export function publishedRevisions(revisions: Record<string, string>) {
  const { definitions: _definitions, datacards: _datacards, ...published } = revisions
  return published
}

/** The sources that pinned a revision, in the order given. */
function definedRevisions(revisions: Record<string, string | undefined>) {
  return Object.fromEntries(Object.entries(revisions).filter((entry): entry is [string, string] => Boolean(entry[1])))
}

function matchupFor(references: GameReferences, matchupId: string) {
  for (const you of references.dispositions) {
    for (const opponent of references.dispositions) {
      if (`${you.id}-vs-${opponent.id}` === matchupId) return { you, opponent }
    }
  }
  return null
}

function terrainUrl(references: GameReferences, matchupId: string, layoutId: string) {
  const matchup = matchupFor(references, matchupId)
  const pack = matchup
    ? references.packs.find((candidate) =>
        candidate.missions.some((mission) =>
          mission.matchups.some(([you, opponent]) => you?.id === matchup.you.id && opponent?.id === matchup.opponent.id),
        ),
      )
    : null
  return matchup && pack ? `/missions/${pack.id}/matchups/${matchup.you.id}/${matchup.opponent.id}#terrain-${layoutId}` : '/missions'
}

function missionReferenceLines(mission: GameReferencePack['missions'][number]): (string | null | undefined)[] {
  const card = mission.card
  return [
    ...mission.matchups.map(([you, opponent]) => `Matchup: ${you?.name ?? 'Unknown'} vs ${opponent?.name ?? 'Unknown'}`),
    mission.roundCap === null ? null : `Primary mission limit per battle round: ${mission.roundCap} VP`,
    mission.gameCap === null ? null : `Primary mission limit per game: ${mission.gameCap} VP`,
    mission.secondaryRoundCap === null ? null : `Secondary mission limit per battle round: ${mission.secondaryRoundCap} VP`,
    mission.secondaryGameCap === null ? null : `Secondary mission limit per game: ${mission.secondaryGameCap} VP`,
    ...missionCardLines(card),
  ]
}

/**
 * A mission card's summary with each award's and action's beneath it, as the card's page shows them: an award under
 * what it pays, an action under its name.
 */
function missionCardSummary(finder: RuleSummaryFinder, card: GameReferencePack['missions'][number]['card'] | null): RecordSummary | null {
  if (!card) return null
  const own = finder.mission('mission-card', card.key)
  const awards = awardsOnce(card.awards).map(({ award }) => ({
    name: `${award.vp} VP${award.per ? ` per ${award.per}` : ''}`,
    summary: awardSummary(finder, award),
  }))
  const actions = (card.actions ?? []).map((action) => ({
    name: `Action: ${action.name}`,
    summary: finder.mission('mission-action', action.id),
  }))
  const parts = summariesUnder([...awards, ...actions])
  if (!own) return parts
  if (!parts) return own
  const blocks = [...ruleSummaryBlocks(own), ...ruleSummaryBlocks(parts)]
  const { source, citations, provisional, record } = own
  return {
    blocks,
    questions: [...own.questions, ...parts.questions],
    ...(source ? { source } : {}),
    ...(citations?.length ? { citations } : {}),
    ...(provisional ? { provisional } : {}),
    ...(parts.grouped ? { grouped: parts.grouped } : {}),
    ...(record ? { record } : {}),
  }
}

const selectionTracking: Record<MissionSelectionKind, string> = {
  punishment: 'punishment nominations with recorded table confirmations',
  guards: 'guards nominations with recorded table confirmations',
  'tempting-target': 'tempting-target nominations',
  beacon: 'manual Beacon nomination',
  'locate-and-deny': 'start-of-battle operation markers with recorded table confirmations and manual Sensor Sweep removals',
  'sensor-sweep': 'manual Sensor Sweep removals of opposing operation markers',
  consecrate: 'consecrated objectives with recorded table confirmations',
  decoy: 'decoyed objectives with recorded table confirmations',
  triangulate: 'triangulated objectives with recorded table confirmations',
  'extract-intel': 'Extract Intelligence operation markers with recorded table confirmations',
  'maintain-control': 'Maintain Control operation markers with recorded table confirmations',
  'booby-trap': 'trapped terrain areas with recorded table confirmations',
  surveil: 'manual removals of opposing operation markers',
}

function missionCardLines(
  card: GameReferencePack['missions'][number]['card'] | GameReferences['secondaries'][number] | null,
): (string | null | undefined)[] {
  return [
    card?.selection ? `Battle tracking: ${selectionTracking[card.selection]}.` : null,
    ...awardsOnce(card?.awards ?? []).flatMap(({ award, triggers }) => [
      award.criteria ? `Scoring: ${award.criteria}` : null,
      `Award: ${award.vp} VP${award.per ? ` per ${award.per}` : ''}${award.max === null ? '' : `, up to ${award.max} VP`}`,
      ...triggers.map(missionTiming),
      award.mode ? `Mode: ${award.mode}` : null,
      award.group ? `Exclusive group: ${award.group}` : null,
    ]),
    ...(card?.actions ?? []).map((action) => `Action: ${action.name}`),
    card?.whenDrawn ? `When drawn: ${card.whenDrawn.operation}.` : null,
    card?.whenDrawn?.roundMax === null || card?.whenDrawn?.roundMax === undefined
      ? null
      : `When-drawn rule applies through battle round ${card.whenDrawn.roundMax}.`,
    card?.whenDrawn?.heldCards.length ? `When-drawn related cards: ${card.whenDrawn.heldCards.join(', ')}.` : null,
  ]
}

function missionTiming(trigger: NonNullable<GameReferencePack['missions'][number]['card']>['awards'][number]['trigger']) {
  const fields = [
    trigger.timing,
    trigger.phase ? `${trigger.phase} phase` : null,
    trigger.playerTurn,
    trigger.roundMin === null ? null : `battle round ${trigger.roundMin} onwards`,
    trigger.roundMax === null ? null : `through battle round ${trigger.roundMax}`,
  ].filter(Boolean)
  return fields.length ? `Timing: ${fields.join('; ')}` : null
}

/** Said where a section's only words are rules text, which Praetorium publishes as names and numbers alone. */
export const TEXT_NOT_PUBLISHED = 'Rules text not published here, and VS Data has no summary of it yet.'

/** A section, with VS Data's summary of the rule it names where it has one. */
const section = (
  baseUrl: string,
  id: string,
  title: string,
  lines: (string | null | undefined)[],
  summary?: RecordSummary | null,
): ReferenceSection | null => {
  const text = lines
    .map((line) => (line ? referenceText(line) : ''))
    .filter(Boolean)
    .join('\n')
  const url = `${baseUrl}#${id}`
  if (summary) return { id, title, text, url, ruleSummary: servedRuleSummary(summary) }
  // A rule whose words are withheld is still a rule an agent can find by name.
  const withheld = !text && lines.some((line) => line && hasTextTokens(line))
  if (!text && !withheld) return null
  return { id, title, text: text || TEXT_NOT_PUBLISHED, url }
}

/** Several rules' summaries as one, each under its name, for a section that lists them. */
export function summariesUnder(named: readonly { name: string; summary: RecordSummary | null }[]): RecordSummary | null {
  const found = named.filter((entry): entry is { name: string; summary: RecordSummary } => Boolean(entry.summary))
  if (!found.length) return null
  // Each grouped rule keeps what its own summary was checked against, by its name, as one summary's would.
  const grouped = found.flatMap(({ name, summary }) => [...provenanceOf(name, summary), ...(summary.grouped ?? [])])
  return {
    blocks: found.flatMap(({ name, summary }) => [{ paragraph: [{ text: name, bold: true as const }] }, ...ruleSummaryBlocks(summary)]),
    questions: found.flatMap(({ summary }) => summary.questions),
    ...(grouped.length ? { grouped } : {}),
  }
}

/** What one rule's summary was checked against, and the VS Data record it is, by the rule's name, where it says anything. */
function provenanceOf(name: string, { source, citations, provisional, record }: RecordSummary): ServedRuleProvenance[] {
  if (!source && !citations?.length && !provisional && !record) return []
  return [
    {
      name,
      ...(source ? { source } : {}),
      ...(citations?.length ? { citations } : {}),
      ...(provisional ? { provisional } : {}),
      ...(record ? { record } : {}),
    },
  ]
}

const present = (sections: (ReferenceSection | null)[]) => sections.filter((entry): entry is ReferenceSection => Boolean(entry))
const attribution = (value: string | null) => (value ? [value] : [])

/** The page a datasheet is read on, which also keys its reference record. */
export const datasheetRoute = (sheet: CanonicalDatasheet) => sheet.referenceRoute ?? { catalogueId: sheet.catalogueId, slug: sheet.slug }

/**
 * The page a record is read on. Reference pages show the base rules only, so a record of another rules version opens the
 * base's page of the same name, or its faction's page where the base has no such record, never an address that 404s.
 */
function referencePages(factions: readonly (ReferenceFaction & { slug: string })[], references: readonly (ServingCatalogue | null)[]) {
  const factionPaths = new Map<string, string>()
  const otherVersions = new Set<string>()
  for (const faction of factions) {
    const path = factionReferenceHref(faction)
    factionPaths.set(faction.id, path)
    factionPaths.set(faction.slug, path)
    if (faction.isDefault === false) otherVersions.add(faction.id).add(faction.slug)
  }
  const factionPath = (faction: string) => factionPaths.get(faction) ?? `/factions/${faction}`
  const basePages = new Set<string>()
  for (const reference of references) {
    for (const sheet of reference?.datasheets.filter(isFull) ?? []) {
      const route = datasheetRoute(sheet)
      if (!otherVersions.has(route.catalogueId)) basePages.add(`${factionPath(route.catalogueId)}/datasheets/${route.slug}`)
    }
    for (const detachment of reference?.detachments.filter(isFull) ?? [])
      if (!otherVersions.has(detachment.factionSlug)) basePages.add(`${factionPath(detachment.factionSlug)}/detachments/${detachment.slug}`)
  }
  return (faction: string, kind: 'datasheets' | 'detachments', slug: string) => {
    const page = `${factionPath(faction)}/${kind}/${slug}`
    return !otherVersions.has(faction) || basePages.has(page) ? page : factionPath(faction)
  }
}

function datasheetDocument(files: CorpusFiles, sheet: CanonicalDatasheet, url: string): ReferenceDocument {
  const route = datasheetRoute(sheet)
  const relationships = [...sheet.attachments, ...sheet.leaders, ...sheet.supporters].map((entry) => entry.name)
  const summaries = datasheetSummaries(files.summaries, sheet)
  return {
    id: `datasheet:${route.catalogueId}:${route.slug}`,
    kind: 'datasheet',
    title: sheet.name,
    faction: sheet.faction,
    url,
    revisions: revisionsForDatasheet(files, sheet),
    attribution: datasheetAttribution(sheet),
    sections: present([
      section(url, 'summary', 'Summary', [
        sheet.faction,
        sheet.points === null ? null : `${sheet.points} points`,
        sheet.keywords.join(', '),
        ...sheet.composition,
        sheet.baseSize ? `Base size: ${sheet.baseSize}` : null,
        sheet.transport,
      ]),
      ...sheet.profiles.map((profile) =>
        section(
          url,
          `profile-${profile.id}`,
          profile.name,
          profile.values.map(
            (value) => `${value.name}: ${value.value}${value.modifiers?.length ? ` (${value.modifiers.join('; ')})` : ''}`,
          ),
        ),
      ),
      // An ability with no printed text that VS Data summarizes, as a VS pick's wargear rule, says only its summary. An army
      // rule says so, as every datasheet of the army repeats it, and one named for a keyword says whether the unit holds it.
      ...sheet.abilities.map((ability, at) =>
        section(
          url,
          `ability-${ability.id}`,
          ability.kind === 'faction' ? `${ability.name} (army rule)` : ability.name,
          [
            ability.source,
            armyRuleKeywordLine(ability),
            ability.description ?? (summaries.abilities[at] ? null : 'Description unavailable.'),
          ],
          summaries.abilities[at],
        ),
      ),
      keywordRulesSection(url, sheet.keywordRules, summaries.keywordRules),
      section(url, 'loadout', 'Loadout', [sheet.loadout]),
      section(url, 'wargear', 'Wargear', sheet.wargearOptions),
      section(
        url,
        'points',
        'Points',
        sheet.costs.map((cost) => [cost.models, 'models', cost.cost, 'points', ...costConditions(cost)].join(' ')),
      ),
      section(url, 'relationships', 'Attachments', relationships),
    ]),
  }
}

/** Whether the unit holds the keyword an army rule is named for (`withArmyRuleKeywords`), as SYNAPSE for Synapse. */
function armyRuleKeywordLine({ name, holdsKeyword }: CanonicalDatasheet['abilities'][number]) {
  if (holdsKeyword === undefined) return null
  const keyword = name.toUpperCase()
  return holdsKeyword
    ? `This unit has the ${keyword} keyword.`
    : `This unit doesn't have the ${keyword} keyword. Every datasheet of the army lists the ${name} army rule.`
}

const readsVsData = (sheet: CanonicalDatasheet) =>
  Object.values(sheet.provenance.fields).some((field) => field.sources.includes('summaries'))

/** VS Data's credit wherever a field of the sheet comes from it, as its costs, base, loadout and wargear now only do, then the sheet's own. */
function datasheetAttribution(sheet: CanonicalDatasheet) {
  return [...(readsVsData(sheet) ? [VS_DATA_ATTRIBUTION] : []), ...attribution(sheet.attribution)]
}

/** VS Data's revision where the sheet reads it, as its credit does, and never the upstream catalogue's or datacards'. */
function revisionsForDatasheet(files: CorpusFiles, sheet: CanonicalDatasheet) {
  return definedRevisions({ ...(readsVsData(sheet) ? files.vsData : {}), rules: sheet.provenance.rules?.revision })
}

function detachmentDocument(files: CorpusFiles, stored: CanonicalDetachment, url: string): ReferenceDocument {
  const detachment = files.bearers(stored)
  const summaries = detachmentSummaries(files.summaries, detachment)
  return {
    id: `detachment:${detachment.factionSlug}:${detachment.slug}`,
    kind: 'detachment',
    title: detachment.name,
    faction: detachment.faction,
    url,
    revisions: files.vsData,
    attribution: [detachment.attribution],
    sections: present([
      section(url, 'summary', 'Summary', [
        detachment.faction,
        detachment.points === null ? null : `${detachment.points} detachment points`,
        detachment.dispositions.join(', '),
      ]),
      ...detachment.rules.map((rule, index) =>
        section(
          url,
          `rule-${routeSlug(rule.name) || index + 1}`,
          rule.name,
          [rule.description ?? (summaries.rules[index] ? null : 'Description unavailable.')],
          summaries.rules[index],
        ),
      ),
      ...detachment.enhancements.map((enhancement, index) =>
        section(
          url,
          `enhancement-${routeSlug(enhancement.name) || index + 1}`,
          enhancement.name,
          // One VS Data keeps a record of has no words of its own: its summary says what it does, and its bearer who takes it.
          [
            enhancement.points === null ? null : `${enhancement.points} points`,
            enhancement.bearer ? enhancementTakenBy(enhancement.bearer) : null,
            enhancement.description ?? (summaries.enhancements[index] ? null : 'Description unavailable.'),
          ],
          summaries.enhancements[index],
        ),
      ),
      ...detachment.upgrades.map((upgrade, index) =>
        section(
          url,
          `upgrade-${routeSlug(upgrade.name) || index + 1}`,
          upgrade.name,
          [
            upgrade.points === null ? null : `${upgrade.points} points`,
            upgrade.description ?? (summaries.upgrades[index] ? null : 'Description unavailable.'),
          ],
          summaries.upgrades[index],
        ),
      ),
      ...detachment.stratagems.map((stratagem, index) =>
        section(
          url,
          `stratagem-${routeSlug(stratagem.name) || index + 1}`,
          stratagem.name,
          [
            stratagem.cp === null ? null : `${stratagem.cp} CP`,
            stratagem.type,
            ...(stratagem.windows ? [stratagemWindowsLabel(stratagem.windows)] : [stratagem.phases.join(', '), stratagem.turn]),
          ],
          summaries.stratagems[index],
        ),
      ),
      keywordRulesSection(url, detachment.keywordRules, summaries.keywordRules),
    ]),
  }
}

/**
 * Each faction's army rules as documents of their own, its parent faction's among them, as its page lists them, so a search
 * by faction finds a chapter's Combat Doctrines. Each is read at its rule on its faction's page, with the summary that
 * page shows. A rule several factions of one rules version play by one VS Data record is `repeated` on all but one: the
 * faction whose record it is, else the first by name, so a search naming no faction finds it once.
 */
function armyRuleDocuments(files: CorpusFiles, factions: NonNullable<ReferenceSources['factions']>, catalogue: CanonicalCatalogue) {
  // A faction's name as its records give it, which a search's faction filter matches; one with no records here is of
  // another rules version's corpus.
  const names = new Map<string, string>()
  for (const record of [...catalogue.datasheets, ...catalogue.detachments])
    if (!names.has(record.catalogueId)) names.set(record.catalogueId, record.faction)
  const documents: ReferenceDocument[] = []
  const ids = new Set<string>()
  const repeated = new Set<string>()
  const playing = new Map<string, { id: string; own: boolean }[]>()
  const named = factions.flatMap((faction) => {
    const name = names.get(faction.id)
    return name ? [{ faction, name }] : []
  })
  for (const { faction, name } of named.toSorted(
    (left, right) => left.name.localeCompare(right.name) || left.faction.id.localeCompare(right.faction.id),
  )) {
    const page = factionReferenceHref(faction)
    const owner = { catalogueId: faction.id, subject: `@${routeSlug(faction.displayName)}` }
    for (const rule of faction.armyRules ?? []) {
      const slug = routeSlug(rule.name)
      const id = `army-rule:${faction.slug}:${slug}`
      if (!slug || ids.has(id)) continue
      ids.add(id)
      const anchor = factionArmyRuleAnchor(rule.name)
      // Read as `FactionAbilities` reads it: by its record first, else by its words or name under the faction's records.
      const summary =
        (rule.vsDataId && files.summaries.byId(faction.id, rule.vsDataId)) ||
        files.summaries.rule(rule.description, { name: rule.name, owner })
      documents.push({
        id,
        kind: 'rule',
        title: rule.name,
        faction: name,
        url: `${page}#${anchor}`,
        revisions: files.vsData,
        attribution: [VS_DATA_ATTRIBUTION],
        sections: present([section(page, anchor, rule.name, [name, 'Army rule', rule.description], summary)]),
      })
      if (rule.vsDataId) {
        const key = `${catalogueEditionId(faction.id) ?? ''}\0${rule.vsDataId}`
        const own = faction.vsFaction?.id === rule.vsDataId.slice(0, rule.vsDataId.indexOf('.'))
        playing.set(key, [...(playing.get(key) ?? []), { id, own }])
      }
    }
  }
  for (const players of playing.values()) {
    const kept = players.find((player) => player.own) ?? players[0]!
    for (const player of players) if (player !== kept) repeated.add(player.id)
  }
  return { documents, repeated }
}

function keywordRulesSection(
  url: string,
  rules: readonly { name: string; description: string }[],
  summaries: readonly (RecordSummary | null)[],
) {
  const summary = summariesUnder(rules.map((rule, at) => ({ name: rule.name, summary: summaries[at] ?? null })))
  return section(
    url,
    'keyword-rules',
    'Keyword rules',
    rules.flatMap((rule) => [rule.name, rule.description]),
    summary,
  )
}

function ruleDocuments(files: CorpusFiles, document: CanonicalCatalogue['ruleDocuments'][number]): ReferenceDocument[] {
  return document.sections.flatMap((ruleSection) =>
    ruleSection.entries.map((entry) => ruleDocument(files, document, ruleSection.slug, ruleSection.title, entry)),
  )
}

function ruleDocument(
  files: CorpusFiles,
  document: CanonicalCatalogue['ruleDocuments'][number],
  sectionSlug: string,
  sectionTitle: string,
  entry: RuleEntry,
): ReferenceDocument {
  const baseUrl = `/rules/${document.slug}/${sectionSlug}`
  return {
    id: `rule:${document.slug}:${entry.anchor}`,
    kind: 'rule',
    title: entry.title,
    faction: null,
    url: `${baseUrl}#${entry.anchor}`,
    revisions: { summaries: document.provenance.summaries.revision },
    attribution: [VS_DATA_ATTRIBUTION],
    sections: present([
      section(
        baseUrl,
        entry.anchor,
        entry.title,
        [entry.code, entry.cost === null ? null : `${entry.cost} CP`],
        files.summaries.coreRule(entry.id),
      ),
      ...entry.clarifications.map((clarification) =>
        section(baseUrl, clarification.anchor, clarification.title, [clarification.code], files.summaries.coreRule(clarification.id)),
      ),
      section(baseUrl, `context-${entry.anchor}`, 'Context', [document.title, sectionTitle]),
    ]),
  }
}

/**
 * What a summary was checked against, for an agent reading Markdown: the official source, or that it has none yet, the
 * publications it cites, and the VS Data record it is; and for a summary grouping several rules, each one's, by its name.
 */
function summaryProvenance(summary: ServedRuleSummary) {
  const lines = ({ source, provisional, citations, record }: Omit<ServedRuleProvenance, 'name'>, name?: string) => {
    const of = name ? ` (${name})` : ''
    return [
      provisional
        ? `Provisional${of}: VS Data has not checked this summary against an official source yet.`
        : source &&
          `Checked against${of}: ${source.title}${source.page ? `, page ${source.page}` : ''}${source.url ? ` (${source.url})` : ''}`,
      citations?.length ? `Cites${of}: ${citations.map(citationText).join('; ')}` : null,
      record ? `VS Data record${of}: ${record.kind} ${record.id}` : null,
    ]
  }
  const all = [...lines(summary), ...(summary.grouped ?? []).flatMap((grouped) => lines(grouped, grouped.name))].filter(Boolean)
  return all.length ? all.join('\n') : null
}

/** A cited publication as a reader credits it: its title, the app's version and data build, its page, and its address. */
function citationText({ title, appVersion, dataBuild, page, url }: RuleSummaryCitation) {
  const build = [appVersion && `version ${appVersion}`, dataBuild === undefined ? null : `data build ${dataBuild}`].filter(Boolean)
  return `${title}${build.length ? ` (${build.join(', ')})` : ''}${page ? `, page ${page}` : ''}${url ? ` (${url})` : ''}`
}

export function referenceDocumentMarkdown(document: ReferenceDocument): string {
  const context = [document.faction, document.kind].filter(Boolean).join(' · ')
  const sections = document.sections
    .map((entry) => {
      const body = [
        entry.text,
        entry.ruleSummary ? `VS Data’s summary:\n\n${entry.ruleSummary.text}` : null,
        entry.ruleSummary ? summaryProvenance(entry.ruleSummary) : null,
      ]
      return `## ${entry.title}\n\n${body.filter(Boolean).join('\n\n')}`
    })
    .join('\n\n')
  const sources = document.attribution.length ? `\n\nSources: ${document.attribution.join('; ')}` : ''
  return `# ${document.title}\n\n${context}\n\n${sections}${sources}\n\nCanonical URL: ${document.url}\n`
}
