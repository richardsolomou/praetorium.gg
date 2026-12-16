import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, expect, it } from 'vitest'
import composition from '../../catalogue/composition.json' with { type: 'json' }
import { completeSteps } from '../shared/steps'
import { readCatalogueComposition } from './catalogueComposition'
import { catalogueSources } from './catalogueSources'
import { textFileId, textHash, textSourcePaths } from './sourceTexts'
import { vsDataReleaseFiles, writeFiles } from './vsData.fixtures'
import { checkVsDataRelease, compactVsDataRelease } from './vsDataRelease'
import { RULE_SUMMARIES, type RuleDocument } from '../contracts/rules'
import { abilitySummaryIn } from '../shared/vsDataAbilities'
import { summaryPlainText } from '../shared/ruleSummaries'
import { textToken } from '../core/sourceText'
import { ruleSummaryFinder } from './referenceSummaries'
import { abilityAliases, type VsDataSummaries, vsDataSummariesSteps, withholdCopiedSummaries } from './vsDataSummaries'

const effect = 'Until the end of the phase, each time a model in your unit makes an attack, add 1 to the Hit roll.'
const stratagem = { id: 'f06fa0ef-917a-57c2-955d-325a082d942c', when: { en: 'Your Shooting phase.' }, effect: { en: effect } }
const directories: string[] = []

const record = (summary: string) => ({
  kind: 'ability',
  id: 'necrons.test.focused-fire',
  aliases: ['gdc.stratagem.f06fa0ef.917a.57c2.955d.325a082d942c'],
  summary,
})
const codex = {
  edition: {
    id: 'codex',
    name: 'Custodes codex',
    status: 'retired',
    default: false,
    catalogueIds: ['1f19-6509-d906-ca10'],
    releases: [{ at: 1, status: 'retired' }],
  },
  sources: { datacards: { ...catalogueSources.datacards, revision: '0'.repeat(40) } },
  overlays: [],
}
const folded = 'mfm-1-7'

/** A snapshot of the base rules and the Custodes codex, each printing the stratagem, with a release per summary given. */
function snapshot(
  releases: { update: string; summary: string; data?: Record<string, unknown> }[],
  others: Parameters<typeof vsDataReleaseFiles>[0] = [],
  cards: [string, unknown][] = [],
  documents: readonly RuleDocument[] = [],
  /** Whether the codex reads the base rules version's release, as VS Data folded it into that one. */
  readsBase = false,
  /** Identity entries beside the records', as one VS Data retired. */
  identity: Parameters<typeof vsDataReleaseFiles>[2] = [],
) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'vs-data-summaries-'))
  directories.push(directory)
  const base = composition.editions.filter((entry) => 'base' in entry && entry.base)
  writeFiles(directory, [
    ['composition.json', JSON.stringify({ ...composition, editions: [...base, readsBase ? { ...codex, summaries: folded } : codex] })],
    ['datacards/11th/gdc/necrons.json', JSON.stringify({ id: 'necrons', stratagems: [stratagem] })],
    ['editions/codex/datacards/11th/gdc/necrons.json', JSON.stringify({ id: 'necrons', stratagems: [stratagem] })],
    ...cards.map(([file, card]): [string, string] => [`datacards/11th/gdc/${file}`, JSON.stringify(card)]),
  ])
  fs.mkdirSync(path.join(directory, 'summaries'))
  releases.forEach(({ update, summary, data }, at) => {
    const unpacked = path.join(directory, `release-${at}`)
    writeFiles(unpacked, vsDataReleaseFiles([{ ...record(summary), ...(data ? { data } : {}) }, ...others], update, identity))
    const edition = checkVsDataRelease(
      unpacked,
      [...base, codex].map((entry) => entry.edition),
    )
    compactVsDataRelease(unpacked, path.join(directory, 'summaries', `${edition}.json`))
  })
  withholdCopiedSummaries(directory)
  const summaries = completeSteps(vsDataSummariesSteps(directory, documents))
  const files = textSourcePaths(directory, readCatalogueComposition(directory))
  const file = (edition: boolean, name = 'necrons.json') =>
    textFileId(files.find(({ path: at }) => at.includes('/editions/') === edition && at.endsWith(`/${name}`))!.url)
  return { summaries, base: file(false), custodes: file(true), card: (name: string) => file(false, name) }
}

afterEach(() => {
  for (const directory of directories.splice(0)) fs.rmSync(directory, { recursive: true, force: true })
})

it('names a stratagem summary for every string its card prints', () => {
  const { summaries, base } = snapshot([{ update: 'MFM 1.7', summary: 'Pick one of your units to hit more often this phase.' }])
  const answer = summaries!.summariesIn(base)
  expect([answer.texts[textHash(stratagem.when.en)], answer.texts[textHash(effect)]]).toEqual([
    ['ability:necrons.test.focused-fire'],
    ['ability:necrons.test.focused-fire'],
  ])
})

it('withholds a summary that repeats a sentence of the card', () => {
  const { summaries, base } = snapshot([{ update: 'MFM 1.7', summary: `Use this in your Shooting phase. ${effect}` }])
  expect(summaries!.summariesIn(base).texts).toEqual({})
})

it('summarizes no rules version but the one a release describes', () => {
  const { summaries, custodes } = snapshot([{ update: 'MFM 1.7', summary: 'Pick one of your units to hit more often.' }])
  expect(summaries!.summariesIn(custodes).texts).toEqual({})
})

it('reads a rules version VS Data folded into another with that one’s release', () => {
  const { summaries, custodes } = snapshot([{ update: 'MFM 1.7', summary: 'Pick one of your units to hit more often.' }], [], [], [], true)
  expect(summaries!.summariesIn(custodes).texts[textHash(effect)]).toEqual(['ability:necrons.test.focused-fire'])
})

it('reads an earlier rules version’s cards with that version’s own release', () => {
  const { summaries, custodes } = snapshot([
    { update: 'MFM 1.7', summary: 'Pick one of your units to hit more often.' },
    { update: codex.edition.name, summary: 'Under the codex, pick a unit to hit more often.' },
  ])
  const answer = summaries!.summariesIn(custodes)
  expect(answer.records[answer.texts[textHash(effect)]![0]!]?.blocks).toEqual([
    { paragraph: [{ text: 'Under the codex, pick a unit to hit more often.' }] },
  ])
})

it('opens a weapon ability a summary prints in brackets', () => {
  const lethalHits = { kind: 'weapon-ability', id: 'lethal-hits', aliases: [], summary: 'A Critical Hit wounds automatically.' }
  const { summaries, base } = snapshot([{ update: 'MFM 1.7', summary: 'Its weapons gain [LETHAL HITS] this phase.' }], [lethalHits])
  expect(summaries!.summariesIn(base).records['ability:necrons.test.focused-fire']?.blocks).toEqual([
    {
      paragraph: [
        { text: 'Its weapons gain ' },
        { text: '[LETHAL HITS]', ability: 'weapon-ability:lethal-hits' },
        { text: ' this phase.' },
      ],
    },
  ])
})

it('opens a keyword with no rule of its own, as a granted MOBILE, as its core keyword record', () => {
  const mobile = { kind: 'core-keyword', id: 'mobile', aliases: [], summary: 'MOBILE models pass through dense terrain.' }
  const { summaries } = snapshot([{ update: 'MFM 1.7', summary: 'Pick one of your units.' }], [mobile])
  const shown = ruleSummaryFinder(summaries).keywordRule({ name: 'Mobile', description: null })
  expect(shown && { record: shown.record, text: summaryPlainText(shown) }).toEqual({
    record: { kind: 'core-keyword', id: 'mobile' },
    text: 'MOBILE models pass through dense terrain.',
  })
})

it('opens the weapon ability a run names where its link names the ability’s core rule', () => {
  const devastatingWounds = {
    kind: 'weapon-ability',
    id: 'devastating-wounds',
    aliases: [],
    summary: 'A Critical Wound inflicts mortal wounds.',
  }
  const summary = 'Its weapons gain [DEVASTATING WOUNDS].'
  const data = { summarySpans: [{ start: 17, end: 37, bold: true, target: { kind: 'core-rule', id: 'devastating-wounds' } }] }
  const { summaries, base } = snapshot([{ update: 'MFM 1.7', summary, data }], [devastatingWounds])
  expect(summaries!.summariesIn(base).records['ability:necrons.test.focused-fire']?.blocks?.[0]).toEqual({
    paragraph: [
      { text: 'Its weapons gain ' },
      { text: '[DEVASTATING WOUNDS]', bold: true, ability: 'weapon-ability:devastating-wounds' },
      { text: '.' },
    ],
  })
})

it('serves a Stratagem’s parts apart, each read as its summary is', () => {
  const parts = {
    when: 'Your Shooting phase.',
    target: 'One **INFANTRY** unit.',
    effect: 'Its weapons gain [LETHAL HITS](vsdata:weapon-ability/lethal-hits).',
    restrictions: 'Not an **AIRCRAFT** unit.',
  }
  const summary = `**When:** ${parts.when}\n\n**Target:** ${parts.target}\n\n**Effect:** ${parts.effect}\n\n**Restrictions:** ${parts.restrictions}`
  const lethalHits = { kind: 'weapon-ability', id: 'lethal-hits', aliases: [], summary: 'A Critical Hit wounds automatically.' }
  const { summaries, base } = snapshot([{ update: 'MFM 1.7', summary, data: { parts } }], [lethalHits])
  expect(summaries!.summariesIn(base).records['ability:necrons.test.focused-fire']?.parts).toEqual({
    when: [{ paragraph: [{ text: 'Your Shooting phase.' }] }],
    target: [{ paragraph: [{ text: 'One ' }, { text: 'INFANTRY', bold: true }, { text: ' unit.' }] }],
    effect: [{ paragraph: [{ text: 'Its weapons gain ' }, { text: 'LETHAL HITS', ability: 'weapon-ability:lethal-hits' }, { text: '.' }] }],
    restrictions: [{ paragraph: [{ text: 'Not an ' }, { text: 'AIRCRAFT', bold: true }, { text: ' unit.' }] }],
  })
})

it('serves a Stratagem written in parts as the same words its summary joins them into', () => {
  const parts = { when: 'Your Shooting phase.', target: '**One** unit.', effect: 'Pick one:\n\n- Hit rolls get +1.\n- Wound rolls get +1.' }
  const summary = `**When:** ${parts.when}\n\n**Target:** ${parts.target}\n\n**Effect:** ${parts.effect}`
  const read = (data?: Record<string, unknown>) => {
    const { summaries, base } = snapshot([{ update: 'MFM 1.7', summary, ...(data ? { data } : {}) }])
    return summaryPlainText(summaries!.summariesIn(base).records['ability:necrons.test.focused-fire']!)
  }
  expect(read({ parts })).toBe(read())
})

it('serves a Markdown summary as its paragraphs and lists, its links landing on the rules they name', () => {
  const summary = 'Pick one:\n\n- [Lethal Hits](vsdata:weapon-ability/lethal-hits)\n- **Re-roll** a Hit roll of 1.'
  const lethalHits = { kind: 'weapon-ability', id: 'lethal-hits', aliases: [], summary: 'A Critical Hit wounds automatically.' }
  const { summaries, base } = snapshot([{ update: 'MFM 1.7', summary }], [lethalHits])
  expect(summaries!.summariesIn(base).records['ability:necrons.test.focused-fire']?.blocks).toEqual([
    { paragraph: [{ text: 'Pick one:' }] },
    {
      list: 'unordered',
      items: [
        [{ text: 'Lethal Hits', ability: 'weapon-ability:lethal-hits' }],
        [{ text: 'Re-roll', bold: true }, { text: ' a Hit roll of 1.' }],
      ],
    },
  ])
})

it('reads a core rule clarification printed in an FAQ’s own words as that FAQ', () => {
  const ruling = 'Measure to the closest point of the base.'
  const faq = { kind: 'faq', id: 'core-rules.errata.drawing-a-line', aliases: ['gdc.faq.72526908.2ec3.4aba.be92.5988e42686e5'] }
  const { summaries, card } = snapshot(
    [{ update: 'MFM 1.7', summary: 'Pick one of your units to hit more often.' }],
    [{ ...faq, summary: 'Lines run between the nearest edges of the bases.' }],
    [
      ['faqs.json', { faqs: [{ id: '72526908-2ec3-4aba-be92-5988e42686e5', errataText: ruling }] }],
      [
        'core/core_rules.json',
        {
          cardType: 'coreRules',
          sections: [
            {
              containers: [
                { id: 'rule', components: [{ type: 'accordion', title: { en: '01.04.06 - Drawing a Line' }, text: { en: ruling } }] },
              ],
            },
          ],
        },
      ],
    ],
  )
  expect(summaries!.summariesIn(card('core_rules.json')).entries['rule#01.04.06']).toBe('faq:core-rules.errata.drawing-a-line')
})

it('serves a linked bracketed weapon ability as that ability, bold with its brackets', () => {
  const summary = 'Its weapons gain **[[DEVASTATING WOUNDS]](vsdata:weapon-ability/devastating-wounds)** this phase.'
  const devastating = { kind: 'weapon-ability', id: 'devastating-wounds', aliases: [], summary: 'Critical Wounds become mortal wounds.' }
  const { summaries, base } = snapshot([{ update: 'MFM 1.7', summary }], [devastating])
  expect(summaries!.summariesIn(base).records['ability:necrons.test.focused-fire']?.blocks).toEqual([
    {
      paragraph: [
        { text: 'Its weapons gain ' },
        { text: '[DEVASTATING WOUNDS]', bold: true, ability: 'weapon-ability:devastating-wounds' },
        { text: ' this phase.' },
      ],
    },
  ])
})

it('links a bracketed weapon ability to the core rule that prints it', () => {
  const devastating = { kind: 'weapon-ability', id: 'devastating-wounds', aliases: [], summary: 'Critical Wounds become mortal wounds.' }
  const rule = { kind: 'core-rule', id: 'devastating-wounds', aliases: [], summary: 'Critical Wounds become mortal wounds.' }
  const document = {
    slug: 'core-rules',
    sections: [{ slug: 'core-abilities', entries: [{ id: 'devastating-wounds', anchor: '24.05', clarifications: [] }] }],
  }
  const { summaries, base } = snapshot(
    [{ update: 'MFM 1.7', summary: 'Its weapons gain [DEVASTATING WOUNDS] this phase.' }],
    [devastating, rule],
    [],
    [document as unknown as RuleDocument],
  )
  expect(summaries!.summariesIn(base).records['ability:necrons.test.focused-fire']?.blocks?.[0]).toEqual({
    paragraph: [
      { text: 'Its weapons gain ' },
      {
        text: '[DEVASTATING WOUNDS]',
        link: { document: 'core-rules', section: 'core-abilities', anchor: '24.05' },
        ability: 'weapon-ability:devastating-wounds',
      },
      { text: ' this phase.' },
    ],
  })
})

// A key stored under a retired record, as a cached rule key, reads the summary of the one record replacing it. A retired
// record's alias another active record holds, here the stratagem card's, still names the active one.
it('serves a retired record’s key the summary of the record replacing it, never shadowing an active name', () => {
  const other = { kind: 'ability', id: 'necrons.test.other', aliases: [], summary: 'Another rule.' }
  const retired = {
    kind: 'ability',
    id: 'necrons.test.old-fire',
    name: 'Old',
    aliases: [record('').aliases[0]!],
    retired: { replacedBy: [other.id] },
  }
  const { summaries, base } = snapshot([{ update: 'MFM 1.7', summary: 'Pick one of your units.' }], [other], [], [], false, [retired])
  const served = summaries!.summariesByKey(null, [`ability:${retired.id}`])[`ability:${retired.id}`]
  expect({
    retired: served ? summaryPlainText(served) : null,
    card: Object.keys(summaries!.summariesIn(base).records),
  }).toEqual({ retired: 'Another rule.', card: ['ability:necrons.test.focused-fire'] })
})

it('serves summaries by record key with the official source and citations they name, and null for one it lacks', () => {
  const { summaries } = snapshot([{ update: 'MFM 1.7', summary: 'Pick one of your units.', data: { provisional: true } }])
  const served = summaries!.summariesByKey(null, ['ability:necrons.test.focused-fire', 'ability:necrons.test.missing'])
  expect({
    found: served['ability:necrons.test.focused-fire'] && {
      source: served['ability:necrons.test.focused-fire'].source,
      citations: served['ability:necrons.test.focused-fire'].citations,
      provisional: served['ability:necrons.test.focused-fire'].provisional,
    },
    missing: served['ability:necrons.test.missing'],
  }).toEqual({
    found: {
      source: { title: 'An app build' },
      citations: [{ type: 'publisher', title: 'A faction pack', url: 'https://example.com/pack.pdf', page: '3' }],
      provisional: true,
    },
    missing: null,
  })
})

it('serves a retained rules version’s summaries by record key from its own release, and none for one it has no release of', () => {
  const { summaries } = snapshot([
    { update: 'MFM 1.7', summary: 'Pick one of your units to hit more often.' },
    { update: codex.edition.name, summary: 'Under the codex, pick a unit to hit more often.' },
  ])
  const key = 'ability:necrons.test.focused-fire'
  expect({
    codex: summaries!.summariesByKey(codex.edition.id, [key])[key]?.blocks,
    unknown: summaries!.summariesByKey('no-such-rules-version', [key]),
  }).toEqual({ codex: [{ paragraph: [{ text: 'Under the codex, pick a unit to hit more often.' }] }], unknown: { [key]: null } })
})

it('keeps nothing read of a rules version once it is forgotten', () => {
  const { summaries, custodes } = snapshot([
    { update: 'MFM 1.7', summary: 'Pick one of your units to hit more often.' },
    { update: codex.edition.name, summary: 'Under the codex, pick a unit to hit more often.' },
  ])
  const reads: string[] = []
  const counted: VsDataSummaries = {
    ...summaries!,
    summariesIn: (file) => {
      reads.push(file)
      return summaries!.summariesIn(file)
    },
    unitsIn: (edition) => {
      reads.push(`units of ${edition}`)
      return summaries!.unitsIn(edition)
    },
  }
  // A corpus's finder, which keeps each book's units and each file's summaries.
  const finder = ruleSummaryFinder(counted)
  const owner = { catalogueId: `${codex.edition.id}~${codex.edition.catalogueIds[0]}`, subject: 'sheet' }
  const readCodex = () => {
    finder.printed(textToken({ file: custodes, transform: 'plain', hash: textHash(effect) }))
    finder.rule(null, { name: 'Focused Fire', owner })
  }
  readCodex()
  const answer = summaries!.summariesIn(custodes)
  summaries!.forget(codex.edition.id)
  reads.length = 0
  readCodex()
  expect({ reads, kept: summaries!.summariesIn(custodes) === answer }).toEqual({ reads: [custodes, 'units of codex'], kept: false })
})

it('serves the rules documents’ summaries by their own ids, apart from every other record', () => {
  const rule = { kind: 'core-rule', id: 'moving', aliases: [], summary: 'Units move in the Movement phase.' }
  const { summaries } = snapshot([{ update: 'MFM 1.7', summary: 'Move one unit.' }], [rule])
  expect(Object.keys(summaries!.summariesIn(RULE_SUMMARIES).records)).toEqual(['core-rule:moving'])
})

it('reads a detachment rule only BSData prints by its BSData id, for its own faction and another fielding the detachment', () => {
  const bloodtainted = {
    kind: 'ability',
    id: 'chaos-daemons.blood-legion.blood-tainted',
    aliases: ['bsdata.1a2b.3c4d.5e6f.7a8b'],
    summary: 'Fight with renewed fury.',
  }
  const { summaries } = snapshot([{ update: 'MFM 1.7', summary: 'Pick one of your units to hit more often.' }], [bloodtainted])
  const units = summaries!.unitsIn(null)
  const summary = units.abilities['chaos-daemons.blood-legion.blood-tainted']
  expect(
    ['@titanicus-traitoris.blood-legion', '@chaos-daemons.blood-legion'].map((owner) =>
      abilitySummaryIn(units, owner, 'Bloodtainted', '1a2b-3c4d-5e6f-7a8b'),
    ),
  ).toEqual([summary, summary])
})

it('serves a unit no BSData alias names under the entry a VS pick holds it by, and an aliased one only by its alias', () => {
  const unit = (id: string, aliases: string[]) => ({ kind: 'unit', id, name: id, aliases, category: 'rosters', data: { sizes: [1] } })
  const { summaries } = snapshot(
    [{ update: 'MFM 1.7', summary: 'Pick one of your units to hit more often.' }],
    [unit('necrons.test-aliased', ['bsdata.aa11.bb22']), unit('necrons.test-only', [])],
  )
  const { units } = summaries!.unitsIn(null)
  expect(Object.entries(units).flatMap(([key, { id }]) => (id.startsWith('necrons.test-') ? [[key, id]] : []))).toEqual([
    ['aa11-bb22', 'necrons.test-aliased'],
    ['vs:necrons.test-only', 'necrons.test-only'],
  ])
})

it('keeps a datasheet whose frozen record is no ability off the record its BSData id is', () =>
  expect(
    abilityAliases(
      { byId: { profile: 'ability:astra-militarum.valkyrie.damaged' }, bySheet: { 'sheet/profile': 'core-ability:damaged' } },
      () => true,
    )['sheet/profile'],
  ).toBe(''))

it('reads the record a BSData id is where its datasheet’s frozen record is one its rules version lacks', () =>
  expect(
    abilityAliases(
      { byId: { profile: 'ability:astra-militarum.valkyrie.damaged' }, bySheet: { 'sheet/profile': 'core-ability:damaged' } },
      (key) => key !== 'core-ability:damaged',
    )['sheet/profile'],
  ).toBeUndefined())
