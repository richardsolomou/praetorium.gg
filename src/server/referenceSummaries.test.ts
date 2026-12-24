import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, expect, it } from 'vitest'
import composition from '../../catalogue/composition.json' with { type: 'json' }
import type { CanonicalCatalogue } from '../contracts/catalogue'
import { withRuleSummaries } from '../core/sourceText'
import { completeSteps } from '../shared/steps'
import { referenceCorpusFor } from './referenceCorpus'
import { datasheetSummaries, detachmentWithSummaries, reminderSummary, ruleSummaryFinder } from './referenceSummaries'
import { vsDataReleaseFiles, writeFiles } from './vsData.fixtures'
import { checkVsDataRelease, compactVsDataRelease } from './vsDataRelease'
import { vsDataSummariesSteps } from './vsDataSummaries'

const directories: string[] = []

afterEach(() => {
  for (const directory of directories.splice(0)) fs.rmSync(directory, { recursive: true, force: true })
})

/** A snapshot of the base rules, summarized by one VS Data release of `records` and `identity`. */
function snapshot(records: Parameters<typeof vsDataReleaseFiles>[0], identity: Parameters<typeof vsDataReleaseFiles>[2] = []) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'reference-summaries-'))
  directories.push(directory)
  const base = composition.editions.filter((entry) => 'base' in entry && entry.base)
  writeFiles(directory, [['composition.json', JSON.stringify({ ...composition, editions: base })]])
  const unpacked = path.join(directory, 'release')
  writeFiles(unpacked, vsDataReleaseFiles(records, base[0]!.edition.name, identity))
  const edition = checkVsDataRelease(
    unpacked,
    base.map((entry) => entry.edition),
  )
  fs.mkdirSync(path.join(directory, 'summaries'))
  compactVsDataRelease(unpacked, path.join(directory, 'summaries', `${edition}.json`))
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

// A core ability another rule gives a unit carries no VS Data record of its own, so it reads the one of its name, as its
// chip does: whatever value it prints, and with or without the `*` a conditional one prints. Benefit of Cover is a core rule.
it('serves a core ability another rule gives a unit the summary of its name', () => {
  const { summaries } = snapshot([
    { kind: 'core-ability', id: 'lone-operative', aliases: [], summary: 'Hard to shoot from afar.' },
    { kind: 'core-ability', id: 'feel-no-pain', aliases: [], summary: 'May ignore lost wounds.' },
    { kind: 'core-rule', id: 'benefit-of-cover', aliases: [], summary: 'Harder to wound in cover.' },
  ])
  const granted = (name: string, kind: 'core' | 'datasheet' = 'core') => ({
    id: `granted:${name}`,
    name,
    source: 'Bodyguard',
    description: null,
    kind,
  })
  const abilities = [
    granted('Lone Operative'),
    granted('Feel No Pain 4+*'),
    granted('Benefit Of Cover'),
    granted('Unrecorded'),
    granted('Lone Operative', 'datasheet'),
  ]
  const found = datasheetSummaries(ruleSummaryFinder(summaries), {
    catalogueId: 'necrons',
    id: 'necrons-unit',
    abilities,
    keywordRules: [],
  })
  expect(found.abilities.map((summary) => summary?.record ?? null)).toEqual([
    { kind: 'core-ability', id: 'lone-operative' },
    { kind: 'core-ability', id: 'feel-no-pain' },
    { kind: 'core-rule', id: 'benefit-of-cover' },
    null,
    null,
  ])
})

it('says a Detachment rule has no description only where it has no summary either', () => {
  const { summaries } = snapshot([{ kind: 'ability', id: 'necrons.test.awakened', aliases: [], summary: 'Your army wakes up.' }])
  const detachment: CanonicalCatalogue['detachments'][number] = {
    catalogueId: 'necrons',
    faction: 'Necrons',
    factionSlug: 'necrons',
    id: 'test',
    slug: 'test',
    name: 'Test',
    points: null,
    dispositions: [],
    rules: [
      { name: 'Awakened', description: null, vsDataId: 'necrons.test.awakened' },
      { name: 'Unrecorded', description: null },
    ],
    enhancements: [],
    upgrades: [],
    stratagems: [],
    keywordRules: [],
    attribution: 'VS Data',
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
  const corpus = referenceCorpusFor({ canonicalCatalogue: () => catalogue, catalogue: () => null, rules: () => null, summaries })!
  const sections = corpus.byId.get('detachment:necrons:test')!.sections.filter(({ id }) => id.startsWith('rule-'))
  expect(sections.map(({ id, text, ruleSummary }) => ({ id, text, summary: ruleSummary?.text ?? null }))).toEqual([
    { id: 'rule-awakened', text: '', summary: 'Your army wakes up.' },
    { id: 'rule-unrecorded', text: 'Description unavailable.', summary: null },
  ])
})
