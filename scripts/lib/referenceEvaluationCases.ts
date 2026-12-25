import type { ReferenceKind } from '../../src/contracts/reference'
import type { ReferenceCorpus } from '../../src/server/referenceCorpus'
import type { ReferenceEvaluationCase } from '../../src/server/referenceEvaluation'
import { isFull } from '../../src/server/referenceLookups'

type QuerySource =
  | { kind: 'document-id' }
  | { kind: 'section-id' }
  | { kind: 'section-title' }
  | { kind: 'section-text'; start: number; words: number }
  | { kind: 'document-title-and-section-text'; start: number; words: number }
  | { kind: 'section-title-plural' }
  | { kind: 'section-title-typo'; remove: number }

type Fixture = {
  name: string
  expectedDocumentId: string
  expectedSectionId: string
  query: QuerySource
  kinds?: ReferenceKind[]
  faction?: string
}

const referenceEvaluationFixtures: readonly Fixture[] = [
  {
    name: 'stable rule id',
    expectedDocumentId: 'rule:core-rules:09.00',
    expectedSectionId: '09.00',
    query: { kind: 'document-id' },
  },
  {
    name: 'printed rule number',
    expectedDocumentId: 'rule:core-rules:09.00',
    expectedSectionId: '09.00',
    query: { kind: 'section-id' },
  },
  {
    name: 'misspelled rule title',
    expectedDocumentId: 'rule:core-rules:09.00',
    expectedSectionId: '09.00',
    query: { kind: 'section-title-typo', remove: 3 },
  },
  {
    name: 'datasheet ability name',
    expectedDocumentId: 'datasheet:grey-knights:strike-squad',
    expectedSectionId: 'ability-vs:grey-knights.strike-squad.sanctifying-ritual',
    query: { kind: 'section-title' },
    kinds: ['datasheet'],
    faction: 'Grey Knights',
  },
  {
    name: 'plural weapon name',
    expectedDocumentId: 'datasheet:adepta-sororitas:battle-sisters-squad',
    expectedSectionId: 'profile-adepta-sororitas.battle-sisters-squad.meltagun',
    query: { kind: 'section-title-plural' },
    kinds: ['datasheet'],
    faction: 'Adepta Sororitas',
  },
  {
    name: 'referenced keyword name',
    expectedDocumentId: 'datasheet:adepta-sororitas:battle-sisters-squad',
    expectedSectionId: 'keyword-rules',
    // Every datasheet has a section titled "Keyword rules", so its title alone ties them all; these are keyword names it
    // lists, more than any one of its weapons has, whose profile would answer as well.
    query: { kind: 'document-title-and-section-text', start: 3, words: 6 },
    kinds: ['datasheet'],
    faction: 'Adepta Sororitas',
  },
  {
    name: 'enhancement name',
    expectedDocumentId: 'detachment:adepta-sororitas:bringers-of-flame',
    expectedSectionId: 'enhancement-fire-and-fury',
    query: { kind: 'section-title' },
    kinds: ['detachment'],
    faction: 'Adepta Sororitas',
  },
  {
    name: 'stratagem name',
    expectedDocumentId: 'detachment:adepta-sororitas:bringers-of-flame',
    expectedSectionId: 'stratagem-carry-forth-the-faithful',
    query: { kind: 'section-title' },
    kinds: ['detachment'],
    faction: 'Adepta Sororitas',
  },
  {
    // Agents of the Imperium prints an ability of the same title.
    name: 'ambiguous ability stays inside its faction',
    expectedDocumentId: 'datasheet:adepta-sororitas:battle-sisters-squad',
    expectedSectionId: 'ability-vs:adepta-sororitas.battle-sisters-squad.defenders-of-the-faith',
    query: { kind: 'section-title' },
    kinds: ['datasheet'],
    faction: 'Adepta Sororitas',
  },
  {
    name: 'force disposition mission matrix',
    expectedDocumentId: 'mission-pack:chapter-approved-2026-2027',
    expectedSectionId: 'matrix',
    query: { kind: 'section-title' },
    kinds: ['mission'],
  },
  {
    name: 'primary mission scoring',
    expectedDocumentId: 'mission:chapter-approved-2026-2027:chapter-approved-2026-2027.death-trap',
    expectedSectionId: 'mission-chapter-approved-2026-2027.death-trap',
    query: { kind: 'document-title-and-section-text', start: 39, words: 5 },
    kinds: ['mission'],
  },
  {
    name: 'secondary mission scoring',
    expectedDocumentId: 'mission:secondary:chapter-approved-2026-2027.assassination',
    expectedSectionId: 'secondary-chapter-approved-2026-2027.assassination',
    query: { kind: 'document-title-and-section-text', start: 8, words: 6 },
    kinds: ['mission'],
  },
  {
    name: 'deployment pattern',
    expectedDocumentId: 'deployment:chapter-approved-2026-2027.tipping-point',
    expectedSectionId: 'deployment-chapter-approved-2026-2027.tipping-point',
    query: { kind: 'section-title' },
    kinds: ['deployment'],
  },
  {
    name: 'terrain layout',
    expectedDocumentId: 'terrain:chapter-approved-2026-2027.disruption-priority-assets-layout-a',
    expectedSectionId: 'terrain-chapter-approved-2026-2027.disruption-priority-assets-layout-a',
    query: { kind: 'section-title' },
    kinds: ['terrain'],
  },
  {
    // A Legends datasheet's ability, found by its section ID alone.
    name: 'Legends ability by section ID',
    expectedDocumentId: 'datasheet:astra-militarum:iron-hand-straken-legends',
    expectedSectionId: 'ability-vs:astra-militarum.iron-hand-straken.cold-steel-and-courage',
    query: { kind: 'section-id' },
    kinds: ['datasheet'],
    faction: 'Astra Militarum',
  },
  {
    name: 'datasheet points',
    expectedDocumentId: 'datasheet:chaos-daemons:pink-horrors',
    expectedSectionId: 'points',
    query: { kind: 'document-title-and-section-text', start: 2, words: 2 },
    kinds: ['datasheet'],
    faction: 'Chaos Daemons',
  },
]

export function referenceEvaluationCases(corpus: ReferenceCorpus): ReferenceEvaluationCase[] {
  validateSourceCases(corpus)
  return referenceEvaluationFixtures.map((fixture) => {
    const document = corpus.byId.get(fixture.expectedDocumentId)
    const section = document?.sections.find((candidate) => candidate.id === fixture.expectedSectionId)
    if (!document || !section) throw new Error(`reference evaluation fixture ${fixture.name} is absent from the active snapshot`)
    return {
      name: fixture.name,
      expectedDocumentId: fixture.expectedDocumentId,
      expectedSectionId: fixture.expectedSectionId,
      query: queryFrom(fixture.query, document.id, document.title, section.id, section.title, section.text),
      kinds: fixture.kinds,
      faction: fixture.faction,
    }
  })
}

function queryFrom(
  source: QuerySource,
  documentId: string,
  documentTitle: string,
  sectionId: string,
  sectionTitle: string,
  sectionText: string,
) {
  if (source.kind === 'document-id') return documentId
  if (source.kind === 'section-id') return sectionId
  if (source.kind === 'section-title') return sectionTitle
  if (source.kind === 'section-title-plural') return `${sectionTitle}s`
  if (source.kind === 'section-title-typo') return `${sectionTitle.slice(0, source.remove)}${sectionTitle.slice(source.remove + 1)}`
  const words = sectionText.normalize('NFKD').match(/[\p{L}\p{N}]+/gu) ?? []
  const excerpt = words.slice(source.start, source.start + source.words).join(' ')
  const query = source.kind === 'document-title-and-section-text' ? `${documentTitle} ${excerpt}` : excerpt
  if (!query) throw new Error(`reference evaluation query is empty for ${documentId}:${sectionId}`)
  return query
}

function validateSourceCases(corpus: ReferenceCorpus) {
  const contradicted = corpus.documents.flatMap((document) =>
    document.sections
      .filter((section) => section.ruleSummary && section.text.includes('Description unavailable.'))
      .map((section) => `${document.id} ${section.id}`),
  )
  if (contradicted.length)
    throw new Error(`${contradicted.length} sections say they have no description beside their summary, such as ${contradicted[0]}`)
  if (
    !corpus.catalogue.datasheets
      .filter(isFull)
      .some((sheet) => Object.values(sheet.provenance.fields).some((field) => field.strategy === 'unresolved'))
  ) {
    throw new Error('reference evaluation requires an unresolved source field')
  }
}
