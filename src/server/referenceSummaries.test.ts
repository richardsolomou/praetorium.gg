import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, expect, it } from 'vitest'
import composition from '../../catalogue/composition.json' with { type: 'json' }
import type { CanonicalCatalogue, CanonicalDatasheet } from '../contracts/catalogue'
import { withRuleSummaries } from '../core/sourceText'
import { completeSteps } from '../shared/steps'
import { bookOf, card, withCards } from './catalogue.fixtures'
import { compileCanonicalCatalogue } from './canonicalCatalogue'
import { referenceCorpusFor } from './referenceCorpus'
import { datasheetWithSummaries, detachmentWithSummaries, reminderSummary, ruleSummaryFinder } from './referenceSummaries'
import { vsDataReleaseFiles, writeFiles } from './vsData.fixtures'
import { checkVsDataRelease, compactVsDataRelease } from './vsDataRelease'
import { vsDataSummariesSteps, withholdCopiedSummaries } from './vsDataSummaries'

const when = 'Your Shooting phase.'
const effect = 'Until the end of the phase, each time a model in your unit makes an attack, add 1 to the Hit roll.'
const directories: string[] = []

afterEach(() => {
  for (const directory of directories.splice(0)) fs.rmSync(directory, { recursive: true, force: true })
})

/** A snapshot of the base rules whose BSData words print the Stratagem's, summarized by one VS Data release of `records` and `identity`. */
function snapshot(records: Parameters<typeof vsDataReleaseFiles>[0], identity: Parameters<typeof vsDataReleaseFiles>[2] = []) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'reference-summaries-'))
  directories.push(directory)
  const base = composition.editions.filter((entry) => 'base' in entry && entry.base)
  writeFiles(directory, [
    ['composition.json', JSON.stringify({ ...composition, editions: base })],
    ['definitions/necrons.json', JSON.stringify({ profiles: [{ characteristics: [when, effect] }] })],
  ])
  const unpacked = path.join(directory, 'release')
  writeFiles(unpacked, vsDataReleaseFiles(records, base[0]!.edition.name, identity))
  const edition = checkVsDataRelease(
    unpacked,
    base.map((entry) => entry.edition),
  )
  fs.mkdirSync(path.join(directory, 'summaries'))
  compactVsDataRelease(unpacked, path.join(directory, 'summaries', `${edition}.json`))
  withholdCopiedSummaries(directory)
  return { directory, summaries: completeSteps(vsDataSummariesSteps(directory, [])) }
}

/** What agents read of a detachment whose Stratagem VS Data summarizes as `summary`. */
function agentAnswer(summary: string, data?: Record<string, unknown>) {
  const { summaries } = snapshot([{ kind: 'ability', id: 'necrons.test.focused-fire', aliases: [], summary, ...(data ? { data } : {}) }])
  const detachment: CanonicalCatalogue['detachments'][number] = {
    catalogueId: 'necrons',
    faction: 'Necrons',
    factionSlug: 'necrons',
    id: 'test',
    slug: 'test',
    name: 'Test',
    points: null,
    dispositions: [],
    rules: [],
    enhancements: [],
    upgrades: [],
    stratagems: [
      {
        id: 'necrons.test.focused-fire',
        name: 'Focused Fire',
        cp: 1,
        type: 'Battle Tactic',
        phases: ['shooting'],
        turn: 'your-turn',
      },
    ],
    keywordRules: [],
    attribution: 'Community data',
  }
  const catalogue: CanonicalCatalogue = {
    format: 'praetorium.canonical-catalogue.v1',
    compilerVersion: 1,
    revisions: {},
    datasheets: [],
    detachments: [detachment],
    ruleDocuments: [],
    issues: [],
  }
  const corpus = referenceCorpusFor({
    canonicalCatalogue: () => catalogue,
    catalogue: () => null,
    rules: () => null,
    summaries,
  })!
  const finder = ruleSummaryFinder(summaries)
  const published = <T>(value: T) => withRuleSummaries(value)
  return {
    section: published(corpus.byId.get('detachment:necrons:test')!).sections.find((entry) => entry.title === 'Focused Fire')!,
    data: published(detachmentWithSummaries(finder, detachment)),
  }
}

it('serves a Stratagem’s summary in its parts in place of its words', () => {
  const parts = {
    when: 'Your Shooting phase.',
    target: 'One unit of yours.',
    effect: 'Your unit hits more often this phase.',
    restrictions: 'Once per battle.',
  }
  const text = `**When:** ${parts.when}\n\n**Target:** ${parts.target}\n\n**Effect:** ${parts.effect}\n\n**Restrictions:** ${parts.restrictions}`
  const { section } = agentAnswer(text, { parts })
  const { source: _source, citations: _citations, record: _record, ...wording } = section.ruleSummary!
  expect(wording).toEqual({ text, ...parts })
})

// An agent credits a summary as a page does: by the official source it was checked against and the publications it cites.
it('serves a summary with the official source and citations it was checked against', () => {
  const { section } = agentAnswer('Pick one of your units to hit more often this phase.')
  expect({
    source: section.ruleSummary?.source,
    citations: section.ruleSummary?.citations,
    provisional: section.ruleSummary?.provisional,
  }).toEqual({
    source: { title: 'An app build' },
    citations: [{ type: 'publisher', title: 'A faction pack', url: 'https://example.com/pack.pdf', page: '3' }],
    provisional: undefined,
  })
})

// VS Data marks a summary provisional only where no official publication backs it, so it cites none.
it('serves a provisional summary as provisional, citing nothing', () => {
  const { section } = agentAnswer('Pick one of your units to hit more often this phase.', { provisional: true, citations: [] })
  expect({ citations: section.ruleSummary?.citations, provisional: section.ruleSummary?.provisional }).toEqual({
    citations: undefined,
    provisional: true,
  })
})

it('never serves a summary that repeats the official text', () => {
  const answer = agentAnswer(`Use it in your Shooting phase. ${effect}`)
  expect(JSON.stringify(answer)).not.toContain(effect)
})

// A VS pick's ability the catalogue prints no text for carries the VS Data record it is (`vsDataId`), whose summary its
// page shows by that id alone: a same-named one of another book is that book's record, a retired record's id reads the
// one replacing it, and an id with no summary shows none. Only this lookup follows a retired id: a detachment card or
// Stratagem keeps its own name, so the shared lookup by id still finds nothing for it.
it('serves a datasheet ability VS Data keys the summary of its record, with no printed text', () => {
  const ability = (id: string, summary: string) => ({ kind: 'ability', id, name: 'Reassembly', aliases: [], summary })
  const { summaries } = snapshot(
    [
      ability('necrons.warriors.reassembly', 'Necron models stand back up.'),
      ability('orks.boyz.reassembly', 'Ork models stand back up.'),
      ability('necrons.warriors.protocols', 'The replacing rule.'),
    ],
    [{ kind: 'ability', id: 'necrons.warriors.old-protocols', name: 'Old', retired: { replacedBy: ['necrons.warriors.protocols'] } }],
  )
  const loaded = bookOf({ name: 'Example Army', selectionEntries: [{ id: 'unit', name: 'Test Unit', type: 'unit' }] })
  loaded.factionContents.set('example-army', withCards('Example Army', new Map([['Test Unit', card()]])))
  const [sheet] = compileCanonicalCatalogue(loaded, { definitions: 'one' }).datasheets
  const keyed = (name: string, vsDataId: string): CanonicalDatasheet['abilities'][number] => ({
    id: `vs:${vsDataId}`,
    name,
    description: null,
    kind: 'wargear',
    vsDataId,
  })
  const served = (catalogueId: string, abilities: CanonicalDatasheet['abilities']) =>
    datasheetWithSummaries(ruleSummaryFinder(summaries), { ...sheet!, catalogueId, abilities }).abilities.map(
      (entry) => (entry as { ruleSummary?: { text: string } | null }).ruleSummary?.text ?? null,
    )
  expect({
    necrons: served('necrons', [
      keyed('Reassembly', 'necrons.warriors.reassembly'),
      keyed('Protocols', 'necrons.warriors.old-protocols'),
      keyed('Unsummarized', 'necrons.warriors.missing'),
    ]),
    orks: served('orks', [keyed('Reassembly', 'orks.boyz.reassembly')]),
    retiredById: ruleSummaryFinder(summaries).byId('necrons', 'necrons.warriors.old-protocols'),
  }).toEqual({
    necrons: ['Necron models stand back up.', 'The replacing rule.', null],
    orks: ['Ork models stand back up.'],
    retiredById: null,
  })
})

// A sheet read from VS Data alone prints a core ability under the record it is (`core-ability:<id>`), with no words of its
// own: it reads that record, as its chip does, on the page, in the corpus and in an MCP answer. One VS Data doesn't
// summarize still says it has no description.
it('serves a core ability a sheet keys by its VS Data record the summary of that record', () => {
  const { summaries } = snapshot([{ kind: 'core-ability', id: 'deep-strike', aliases: [], summary: 'Arrives from reserves.' }])
  const loaded = bookOf({ name: 'Example Army', selectionEntries: [{ id: 'unit', name: 'Test Unit', type: 'unit' }] })
  loaded.factionContents.set('example-army', withCards('Example Army', new Map([['Test Unit', card()]])))
  const compiled = compileCanonicalCatalogue(loaded, { definitions: 'one' })
  const core = (id: string, name: string): CanonicalDatasheet['abilities'][number] => ({ id, name, description: null, kind: 'core' })
  const sheet = {
    ...compiled.datasheets[0]!,
    abilities: [core('core-ability:deep-strike', 'Deep Strike'), core('core-ability:hover', 'Hover')],
  }
  const corpus = referenceCorpusFor({
    canonicalCatalogue: () => ({ ...compiled, datasheets: [sheet] }),
    catalogue: () => null,
    rules: () => null,
    summaries,
  })!
  const sections = corpus.documents
    .find((document) => document.kind === 'datasheet')!
    .sections.filter((section) => section.id.startsWith('ability-'))
  const answer = datasheetWithSummaries(ruleSummaryFinder(summaries), sheet).abilities
  expect({
    corpus: sections.map((section) => [section.text, section.ruleSummary?.text ?? null]),
    answer: answer.map((ability) => (ability as { ruleSummary?: { text: string } | null }).ruleSummary?.text ?? null),
  }).toEqual({
    corpus: [
      ['', 'Arrives from reserves.'],
      ['Description unavailable.', null],
    ],
    answer: ['Arrives from reserves.', null],
  })
})

// A keyword rule's name reads as one VS Data record, as its chip reads it (`useKeywordSummary`): "Anti-Infantry 4+" is
// Anti, which no name a datasheet ability takes ("anti-infantry") would find.
it('serves a keyword rule the summary of the record its name reads as, as its chip does', () => {
  const { summaries } = snapshot([{ kind: 'weapon-ability', id: 'anti', aliases: [], summary: 'Wounds the keyword more easily.' }])
  const found = ruleSummaryFinder(summaries).keywordRule({ name: 'Anti-Infantry 4+', description: null })
  expect(found).toMatchObject({ blocks: [{ paragraph: [{ text: 'Wounds the keyword more easily.' }] }] })
})

// A glossary rule naming its army or Detachment rule record (`vsDataId`) reads that record, as its chip does: with an owner
// always, with none only where it has no words of its own; and a record its rules version doesn't summarize reads the rule
// as it would without one.
it('serves a glossary rule the record it names, by its owner', () => {
  const { summaries } = snapshot([
    { kind: 'ability', id: 'necrons.oath', aliases: [], summary: 'The army rule.' },
    { kind: 'core-rule', id: 'fall-back', aliases: [], summary: 'Move away from combat.' },
  ])
  const finder = ruleSummaryFinder(summaries)
  const owner = { catalogueId: 'necrons', subject: 'necrons-unit' }
  const read = (description: string | null, vsDataId: string, by?: typeof owner) =>
    finder.keywordRule({ name: 'Fall Back', description, vsDataId }, by)?.record ?? null
  expect({
    owned: read('Catalogue words.', 'necrons.oath', owner),
    unowned: read(null, 'necrons.oath'),
    wordedUnowned: read('Catalogue words.', 'necrons.oath'),
    unsummarized: read(null, 'necrons.missing', owner),
  }).toEqual({
    owned: { kind: 'ability', id: 'necrons.oath' },
    unowned: { kind: 'ability', id: 'necrons.oath' },
    wordedUnowned: { kind: 'core-rule', id: 'fall-back' },
    unsummarized: { kind: 'core-rule', id: 'fall-back' },
  })
})

// An agent can name the record a summary is, as a page links it: found by an id, the record holding that id, an aliased
// id's active one.
it('names the VS Data record a summary found by its record is', () => {
  const { section, data } = agentAnswer('Your unit hits more often this phase.')
  const { summaries } = snapshot([
    { kind: 'ability', id: 'necrons.unit.reassembly', aliases: ['necrons.unit.old-reassembly'], summary: 'Stands back up.' },
    { kind: 'weapon-ability', id: 'anti', aliases: [], summary: 'Wounds the keyword more easily.' },
    { kind: 'core-rule', id: 'fall-back', aliases: [], summary: 'Move away from combat.' },
    { kind: 'mission-card', id: 'take-and-hold', aliases: [], summary: 'Score for objectives you hold.' },
  ])
  const keyed = ruleSummaryFinder(summaries)
  expect({
    section: section.ruleSummary?.record,
    record: (data.stratagems[0] as { ruleSummary?: { record?: unknown } }).ruleSummary?.record,
    aliased: keyed.byId('necrons', 'necrons.unit.old-reassembly')?.record,
    keyword: keyed.keywordRule({ name: 'Anti-Infantry 4+', description: null })?.record,
    coreRule: keyed.coreRule('fall-back')?.record,
    mission: keyed.mission('mission-card', 'take-and-hold')?.record,
  }).toEqual({
    section: { kind: 'ability', id: 'necrons.test.focused-fire' },
    record: { kind: 'ability', id: 'necrons.test.focused-fire' },
    aliased: { kind: 'ability', id: 'necrons.unit.reassembly' },
    keyword: { kind: 'weapon-ability', id: 'anti' },
    coreRule: { kind: 'core-rule', id: 'fall-back' },
    mission: { kind: 'mission-card', id: 'take-and-hold' },
  })
})

// An agent reads a battle's alert as its battle screen shows it (`reminderSummarySource`): a core ability whose words name
// no record by its name, and a Detachment rule frozen with its VS Data record by that record, each naming the record. A
// Detachment rule saved before alerts froze their record has none, as on the screen.
it('names the VS Data record of a battle alert as its battle screen finds it', () => {
  const { summaries } = snapshot([
    { kind: 'core-ability', id: 'deadly-demise', aliases: [], summary: 'Hurts units nearby when destroyed.' },
    { kind: 'ability', id: 'necrons.test.awakened', aliases: [], summary: 'Your army wakes up.' },
  ])
  const built = { catalogueId: 'necrons', picks: [{ entryId: 'necrons-unit' }] }
  const alert = (key: string, ability: string, vsDataId?: string) =>
    reminderSummary(
      ruleSummaryFinder(summaries),
      { key, ability, description: '', unit: { index: 0, name: 'Unit' }, ...(vsDataId ? { vsDataId } : {}) },
      built,
    )?.record
  expect({
    core: alert('core:deadly-demise-d3:0', 'Deadly Demise D3'),
    detachment: alert('detachment:test:awakened', 'Awakened', 'necrons.test.awakened'),
    unrecorded: alert('detachment:test:awakened', 'Awakened'),
  }).toEqual({
    core: { kind: 'core-ability', id: 'deadly-demise' },
    detachment: { kind: 'ability', id: 'necrons.test.awakened' },
    unrecorded: undefined,
  })
})
