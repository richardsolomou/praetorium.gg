import { battleChoices, savedBattleChoice } from '../core/battleChoices'
import { activeCombatRules, combatRuleKey, type CombatRule } from '../core/combatRules'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { bsdataRecordsIn } from './bsdataRecords'
import { missionPack, vsDataReleaseFiles, writeFiles } from './vsData.fixtures'
import { checkVsDataRelease, compactVsDataRelease, retiredVsDataLine, vsDataReleaseErrors, writeVsDataConstruction } from './vsDataRelease'
import { vsDataConstructionSchema, vsDataDefinitions } from '../core/vsDataConstruction'
import { vsDataRecordOfBsdata, vsDataSummariesSchema, vsDataUnitSchema } from '../shared/vsData'
import { actsOutsideCombat, textFactsOfVsData } from '../shared/vsDataEffects'
import { grantLocalKey, parsedAbilityGrants } from '../shared/catalogueAbilityGrants'
import { vsDataEffectsPath } from '../shared/vsDataEffectBlocks'
import type { RuleSummaryBlock } from '../contracts/rules'
import { optionsWithSharedLimits, unitOption } from '../shared/vsDataUnitLines'

const record = { kind: 'ability', id: 'necrons.test.phase-shift', aliases: [], summary: 'Move one unit.' }
let directory: string

beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'vs-data-release-'))
  writeFiles(directory, vsDataReleaseFiles([record]))
})
afterEach(() => fs.rmSync(directory, { recursive: true, force: true }))

/** Replaces the release in `directory` by one of these records. */
const rebuild = (...release: Parameters<typeof vsDataReleaseFiles>) => {
  fs.rmSync(directory, { recursive: true, force: true })
  writeFiles(directory, vsDataReleaseFiles(...release))
}
/** What a snapshot keeps of the release in `directory`: its summaries, and its rules' effect blocks as `effects`. */
const snapshot = () => {
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  const effectsFile = vsDataEffectsPath(file)
  const { effects } = JSON.parse(fs.readFileSync(effectsFile, 'utf8'))
  const compact = { ...JSON.parse(fs.readFileSync(file, 'utf8')), effects }
  fs.rmSync(file)
  fs.rmSync(effectsFile)
  return compact
}
const compacted = (...release: Parameters<typeof vsDataReleaseFiles>) => {
  rebuild(...release)
  return snapshot()
}
/** The construction file of the release in `directory`, as the server parses it. */
const constructionSnapshot = () => {
  const file = `${directory}.construction.json`
  writeVsDataConstruction(directory, file)
  const construction = vsDataConstructionSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')))
  fs.rmSync(file)
  return construction
}
const constructionOf = (...release: Parameters<typeof vsDataReleaseFiles>) => {
  rebuild(...release)
  return constructionSnapshot()
}
const roster = (kind: string, id: string, data: unknown, name = id) => ({ kind, id, name, aliases: [], category: 'rosters', data })
/** A record's data stating `fields` as VS Data's typed facts. */
const stating = (fields: object) => ({ facts: { format: 'vs-data-facts', version: '1', fields } })
/** A record of its own ID that states only these facts. */
const statingRecord = (id: string, fields: object) => ({ ...record, id, data: stating(fields) })
/** What the snapshot keeps of one record that states only these facts. */
const effectsOf = (fields: object) => compacted([{ ...record, data: stating(fields) }]).effects['ability:necrons.test.phase-shift']

it('keeps Snap Shooting by reference with the range and roll of its core rule', () => {
  const snap = { kind: 'core-rule', id: 'snap-shooting' }
  const reaction = {
    extraAttacks: [{ kind: 'reaction', attack: 'shoot', to: 'unit', after: 'stratagem-used' }],
    stratagem: { target: { side: 'friendly', excludedKeywords: ['TEST KEYWORD'] } },
    detail: { effect: { action: 'shoot', mode: snap.id } },
  }
  const core = {
    ...record,
    ...snap,
    data: stating({
      detail: {
        selection: { rangeInches: 18, maxTargets: 1 },
        hit: { requiresNaturalRoll: 5, ignoresBallisticSkill: true, ignoresModifiers: true, reRollAllowed: false, canBeCritical: false },
      },
    }),
  }
  const read = (references: object[]) => compacted([statingRecord('core.fire-overwatch', { ...reaction, references }), core]).effects
  const linked = read([snap])
  expect(textFactsOfVsData(linked['core-rule:snap-shooting']).snapShootingProfile).toEqual({ hitsOn: 5, range: 18 })
  expect(textFactsOfVsData(linked['ability:core.fire-overwatch'])).toMatchObject({
    snapShootingRule: 'core-rule:snap-shooting',
    stratagemTarget: { allowed: [], excluded: ['test keyword'] },
  })
  expect(textFactsOfVsData(read([{ ...snap, kind: 'core-ability' }])['ability:core.fire-overwatch']).snapShootingRule).toBeNull()
})

it('keeps reserve card round limits, departure triggers and target coverage through compaction', () => {
  const reserveCard = (id: string, detail: object, target?: object) => ({
    ...record,
    id,
    name: id,
    data: {
      ruleType: 'core-stratagem',
      cp: 1,
      stratagem: { phases: ['movement'], turn: 'own' },
      ...stating({
        stratagem: { limit: 'phase', ...(target ? { target } : {}) },
        reserves: { enters: { to: 'unit' } },
        detail,
      }),
    },
  })
  const excludes = 'core.reserve-round-exclusion'
  const minimum = 'core.reserve-minimum-round'
  const compact = compacted([
    reserveCard(
      excludes,
      { restrictions: { notInBattleRound: [1] }, trigger: { earliestBattleRound: 2 } },
      {
        count: 1,
        side: 'friendly',
        excludedKeywords: ['AIRCRAFT'],
      },
    ),
    reserveCard(minimum, { restrictions: [{ fromBattleRound: 3 }] }),
  ])
  expect(
    Object.fromEntries(compact.stratagems.map(({ id, excludedRounds }: { id: string; excludedRounds: number[] }) => [id, excludedRounds])),
  ).toEqual({
    [excludes]: [1],
    [minimum]: [1, 2],
  })
  expect(textFactsOfVsData(compact.effects[`ability:${excludes}`])).toMatchObject({
    departure: { fromRound: 2 },
    reserveTargets: [{ allowed: [[]], excluded: ['aircraft'] }],
  })
  expect(textFactsOfVsData(compact.effects[`ability:${minimum}`])).toMatchObject({
    departure: { fromRound: null },
    reserveTargets: [],
  })
})

it('keeps transport keyword permissions and typed ability removals in a compact release', () => {
  const embarking = { as: ['INFANTRY'], within: ['ASTRA MILITARUM'], space: 7 }
  const abilities = [
    { ability: 'Scouts 9"', core: { ability: 'scouts', inches: 9 }, to: 'bearer' },
    { ability: 'Deadly Demise', core: { ability: 'deadly-demise' }, to: 'unit' },
  ]
  const facts = textFactsOfVsData(effectsOf({ embarking, removes: { abilities } }))
  expect(facts.unreadEffects).toBeUndefined()
  expect(facts.embarking).toEqual(embarking)
  expect(facts.abilityRemovals).toEqual(abilities.map(({ ability, core, to }) => ({ ability, core, recipient: to })))
})

it('keeps model identity beside the embarking block for older readers', () => {
  const selector = { with: 'own-unit', models: ['HEAVY TROOPER'], space: 2 }
  const embarking = { ...selector, modelIds: ['synthetic.squad.heavy-trooper'] }
  const compact = effectsOf({ embarking })
  expect(compact.embarking).toEqual(selector)
  expect(textFactsOfVsData(compact).embarking).toEqual(embarking)
})

it('keeps the affected reserve models separate from the targets that enable their move', () => {
  const trooper = { count: 1, side: 'friendly', entity: 'model', keywords: ['TROOPER'] }
  const commander = { count: 1, side: 'friendly', entity: 'model', keywords: ['COMMANDER'] }
  const followers = { ...trooper, keywords: ['TROOPER', 'INFANTRY'], excludedKeywords: ['AIRCRAFT'], atLeast: true }
  const target = { oneOf: [trooper, { allOf: [commander, followers] }] }
  const compact = effectsOf({
    stratagem: { target },
    reserves: { enters: { to: 'friendly', recipientKeywords: ['TROOPER'], conditional: true } },
  })
  expect(textFactsOfVsData(compact).reserveTargets).toEqual([
    { allowed: [['trooper']], excluded: [] },
    { allowed: [['commander', 'trooper']], excluded: [] },
    { allowed: [['trooper', 'infantry']], excluded: ['aircraft'] },
  ])
  const one = effectsOf({ stratagem: { target: followers }, reserves: { enters: { to: 'friendly', recipientKeywords: ['TROOPER'] } } })
  expect(textFactsOfVsData(one).reserveTargets).toEqual([{ allowed: [['trooper', 'infantry']], excluded: ['aircraft'] }])
})

it('accepts a release holding exactly what its manifest lists', () => {
  expect(vsDataReleaseErrors(directory)).toEqual([])
})

it('leaves the release it compacts as it was', () => {
  snapshot()
  expect(vsDataReleaseErrors(directory)).toEqual([])
})

it('refuses a record whose bytes differ from the manifest', () => {
  fs.appendFileSync(path.join(directory, 'records/rules-reference/ability/necrons.test.phase-shift.json'), ' ')
  expect(vsDataReleaseErrors(directory)).toEqual(['records/rules-reference/ability/necrons.test.phase-shift.json: checksum mismatch'])
})

it('refuses a file the manifest does not list', () => {
  fs.writeFileSync(path.join(directory, 'records/extra.json'), '{}')
  expect(vsDataReleaseErrors(directory)).toEqual(['records/extra.json: not listed in the manifest'])
})

it('refuses a symbolic link inside the release', () => {
  fs.symlinkSync('/etc/hosts', path.join(directory, 'records/link.json'))
  expect(vsDataReleaseErrors(directory)).toEqual(['records/link.json: not a regular file'])
})

it('refuses a release for an MFM no rules version plays', () => {
  rebuild([record], 'MFM 1.5')
  expect(() => checkVsDataRelease(directory, [{ id: 'mfm-1-6', name: 'MFM 1.6' }])).toThrow(
    'describes 11th MFM 1.5, which no rules version plays',
  )
})

// An earlier pinned release keeps only its construction file, under the line its tag names, so saved picks holding its VS
// IDs still build: a wrong line would file it beside the playing version's, or drop it.
it('names the retired line an earlier release’s tag gives, and none for a release a rules version plays', () => {
  rebuild([record], 'MFM 1.5')
  const editions = [{ id: 'mfm-1-6', name: 'MFM 1.6' }]
  expect(retiredVsDataLine(directory, editions, 'rules-mfm-1-5-v0.1.30')).toBe('mfm-1-5')
  expect(retiredVsDataLine(directory, [...editions, { id: 'mfm-1-5', name: 'MFM 1.5' }], 'rules-mfm-1-5-v0.1.30')).toBeNull()
  expect(() => retiredVsDataLine(directory, editions, 'v0.1.30')).toThrow('describes 11th MFM 1.5, which no rules version plays')
  expect(() => retiredVsDataLine(directory, editions, 'rules-mfm-1-6-v0.1.30')).toThrow('which no rules version plays')
})

it('keeps the credit each adapted record names, once', () => {
  const credit = {
    credit: 'A data project',
    url: 'https://example.com/data',
    licence: 'https://creativecommons.org/licenses/by/4.0/legalcode',
  }
  const compact = compacted([
    { ...record, attribution: credit },
    { ...record, id: 'necrons.test.other', attribution: credit },
  ])
  expect(compact.attributions).toEqual([credit])
})

it('keeps the official source and citations each record names, and whether it is provisional', () => {
  const compact = compacted([record, { ...record, id: 'necrons.test.copied', data: { provisional: true } }])
  const kept = (compact as { records: Record<string, unknown>[] }).records.map(({ id, source, citations, provisional }) => ({
    id,
    source,
    citations,
    provisional,
  }))
  kept.sort((left, right) => String(left.id).localeCompare(String(right.id)))
  const citations = [{ type: 'publisher', title: 'A faction pack', url: 'https://example.com/pack.pdf', page: '3' }]
  expect(kept).toEqual([
    { id: 'necrons.test.copied', source: { title: 'An app build' }, citations, provisional: true },
    { id: 'necrons.test.phase-shift', source: { title: 'An app build' }, citations, provisional: undefined },
  ])
})

// Praetorium never credits BattleBase, BSData or Wahapedia for a summary, so a release whose provenance names one is refused.
it.each([
  ['citations', { data: { citations: [{ type: 'publisher', title: 'Rules from Wahapedia', url: 'https://wahapedia.ru/wh40k10ed' }] } }],
  ['attribution', { attribution: { credit: 'BSData', url: 'https://github.com/BSData/wh40k-10e', licence: 'https://example.com' } }],
  ['citation page', { data: { citations: [{ type: 'publisher', title: 'A faction pack', page: 'as Wahapedia prints it' }] } }],
])('refuses a summary whose %s credits a source Praetorium never credits', (_field, extra) => {
  rebuild([{ ...record, ...extra }])
  expect(() => compactVsDataRelease(directory, `${directory}.json`)).toThrow('ability:necrons.test.phase-shift')
})

it('keeps each Stratagem’s typed facts, naming the Detachment it references', () => {
  const stratagem = {
    kind: 'ability',
    id: 'adeptus-custodes.shadowkeepers.no-escape',
    aliases: [],
    summary: 'No escape.',
    data: {
      ruleType: 'stratagem',
      cp: 1,
      detachment: { kind: 'detachment', id: 'adeptus-custodes.shadowkeepers' },
      stratagem: {
        phases: ['shooting', 'fight'],
        turn: 'any',
        windows: [
          { phase: 'shooting', turn: 'opponent' },
          { phase: 'fight', turn: 'any' },
        ],
      },
      facts: { format: 'vs-data-facts', version: '1', fields: { stratagem: { limit: 'battle' } } },
    },
  }
  const compact = compacted([stratagem], 'MFM 1.6', [{ kind: 'detachment', id: 'adeptus-custodes.shadowkeepers', name: 'Shadowkeepers' }])
  const [kept] = compact.stratagems
  expect([kept.detachment, kept.limit, kept.windows.length]).toEqual(['Shadowkeepers', 'battle', 2])
})

it('keeps the name of each weapon and core ability and core keyword, the keywords datasheets print', () => {
  const compact = compacted([record], 'MFM 1.6', [
    { kind: 'weapon-ability', id: 'sustained-hits', name: 'Sustained Hits' },
    { kind: 'core-ability', id: 'deep-strike', name: 'Deep Strike' },
    { kind: 'core-keyword', id: 'mobile', name: 'Mobile' },
    { kind: 'detachment', id: 'space-marines.gladius', name: 'Gladius Task Force' },
  ])
  expect(compact.keywords).toEqual({
    'weapon-ability:sustained-hits': 'Sustained Hits',
    'core-ability:deep-strike': 'Deep Strike',
    'core-keyword:mobile': 'Mobile',
  })
})

it('keeps where each rule of the rules documents reads and how a page addresses it', () => {
  const coreRule = (id: string, name: string, data: Record<string, unknown>) => ({
    kind: 'core-rule',
    id,
    name,
    aliases: [],
    summary: `${name} summary.`,
    data: { document: 'Core Rules', section: '15. Stratagems', ...data },
  })
  const compact = compacted([
    coreRule('command-re-roll', 'Command Re-Roll', {
      ruleNumber: '15.02',
      order: 4,
      anchor: '15.02',
      stratagem: { kind: 'ability', id: 'core.command-re-roll' },
    }),
    coreRule('command-re-roll.once', 'Once Per Phase', {
      ruleNumber: '15.02.01',
      order: 5,
      anchor: '15.02.01',
      parent: { kind: 'core-rule', id: 'command-re-roll' },
    }),
  ])
  expect(compact.coreRules).toEqual([
    {
      id: 'command-re-roll',
      name: 'Command Re-Roll',
      document: 'Core Rules',
      section: '15. Stratagems',
      number: '15.02',
      parent: null,
      order: 4,
      anchor: '15.02',
      stratagem: 'core.command-re-roll',
    },
    {
      id: 'command-re-roll.once',
      name: 'Once Per Phase',
      document: 'Core Rules',
      section: '15. Stratagems',
      number: '15.02.01',
      parent: 'command-re-roll',
      order: 5,
      anchor: '15.02.01',
      stratagem: null,
    },
  ])
})

it('keeps what each Detachment’s build prints, with the Detachment’s ID', () => {
  const detachment = {
    kind: 'detachment',
    id: 'space-marines.ironstorm-spearhead',
    name: 'Ironstorm Spearhead',
    aliases: [],
    category: 'rosters',
    data: {
      stratagems: ['space-marines.medusas-wrath.ancient-fury'],
      stratagemsUnlisted: ['Mercy Is Weakness'],
      enhancements: ['space-marines.medusas-wrath.adept-of-the-omnissiah'],
      enhancementsUnlisted: ['Master of Machine War'],
    },
  }
  const compact = compacted([record, detachment], 'MFM 1.4')
  expect(compact.detachments).toEqual([
    {
      id: detachment.id,
      name: 'Ironstorm Spearhead',
      stratagems: ['space-marines.medusas-wrath.ancient-fury'],
      stratagemsUnlisted: ['Mercy Is Weakness'],
      enhancements: ['space-marines.medusas-wrath.adept-of-the-omnissiah'],
      enhancementsUnlisted: ['Master of Machine War'],
    },
  ])
})

// VS Data retires a record into its successor, as Pactbound Zealots' four per-god Detachment rules retire into Marks of
// Chaos. The retired id, key and aliases redirect to it in a map of their own, never among the entries effects, the offline
// bundle and card joins read.
it('keeps a redirect from a retired record’s key, id and aliases to the one record replacing it, apart from the entries', () => {
  const marks = {
    kind: 'ability',
    id: 'chaos-space-marines.pactbound-zealots.marks-of-chaos',
    aliases: [],
    summary: 'Each unit takes a mark.',
  }
  const khorne = {
    kind: 'ability',
    id: 'chaos-space-marines.pactbound-zealots.khorne',
    name: 'KHORNE',
    aliases: ['gdc.detachment-rule.b7c5bcb7.khorne'],
    retired: { replacedBy: [marks.id] },
  }
  const compact = compacted([marks], 'MFM 1.6', [khorne])
  expect({ entries: compact.entries[`ability:${marks.id}`], redirects: compact.redirects }).toEqual({
    entries: [],
    redirects: {
      [`ability:${khorne.id}`]: `ability:${marks.id}`,
      [khorne.id]: `ability:${marks.id}`,
      'gdc.detachment-rule.b7c5bcb7.khorne': `ability:${marks.id}`,
    },
  })
})

// VS Data retires Kairos Fateweaver's One Head Looks Forward into two records, each referencing its own Kairos: the Index
// datasheet's Tactical Leader and the Thousand Sons datasheet's own One Head Looks Forward. Both datasheets' BSData profiles
// are aliased on the retired record, so each joins the successor its datasheet's unit has, and a lookup naming another
// datasheet, or none, joins neither, never a guess.
it('joins a profile of a record retired into several successors as the one its datasheet’s unit has', () => {
  const daemons = { kind: 'unit', id: 'chaos-daemons.kairos-fateweaver', name: 'Kairos Fateweaver', aliases: ['bsdata.26bd.56be'] }
  const sons = { kind: 'unit', id: 'thousand-sons.kairos-fateweaver', name: 'Kairos Fateweaver', aliases: ['bsdata.bd22.9def'] }
  const changeling = { kind: 'unit', id: 'chaos-daemons.the-changeling', name: 'The Changeling', aliases: ['bsdata.c4a1.0b7e'] }
  const lord = { kind: 'unit', id: 'chaos-daemons.lord-of-change', name: 'Lord of Change', aliases: ['bsdata.9e1d.33a0'] }
  const leader = {
    kind: 'ability',
    id: 'chaos-daemons.kairos-fateweaver.tactical-leader',
    aliases: [],
    summary: 'Gain a Command point.',
    references: [{ kind: 'unit', id: daemons.id }],
  }
  const forward = {
    kind: 'ability',
    id: 'thousand-sons.kairos-fateweaver.one-head-looks-forward',
    aliases: [],
    summary: 'Look ahead.',
    references: [{ kind: 'unit', id: sons.id }],
  }
  // The Lord of Change has two successors: one the release keeps, and one it leaves out for want of a summary.
  const lordKept = {
    kind: 'ability',
    id: 'chaos-daemons.lord-of-change.kept',
    aliases: [],
    summary: 'Kept.',
    references: [{ kind: 'unit', id: lord.id }],
  }
  const lordDropped = {
    kind: 'ability',
    id: 'chaos-daemons.lord-of-change.dropped',
    name: 'Dropped',
    references: [{ kind: 'unit', id: lord.id }],
  }
  const retired = {
    kind: 'ability',
    id: 'chaos-daemons.kairos-fateweaver.one-head-looks-forward',
    name: 'One Head Looks Forward',
    aliases: ['bsdata.7b59.bde5', 'bsdata.f742.c180'],
    retired: { replacedBy: [leader.id, forward.id, lordKept.id, lordDropped.id] },
  }
  const compact = compacted([leader, forward, lordKept], 'MFM 1.7', [daemons, sons, changeling, lord, lordDropped, retired])
  const records = bsdataRecordsIn(vsDataSummariesSchema.parse(compact), null)
  expect({
    index: vsDataRecordOfBsdata(records, '7b59-bde5', '26bd-56be'),
    sons: vsDataRecordOfBsdata(records, 'f742-c180', 'bd22-9def'),
    otherSheet: vsDataRecordOfBsdata(records, 'f742-c180', 'c4a1-0b7e'),
    sharedWithDropped: vsDataRecordOfBsdata(records, 'f742-c180', '9e1d-33a0'),
    noSheet: vsDataRecordOfBsdata(records, 'f742-c180'),
  }).toEqual({
    index: `ability:${leader.id}`,
    sons: `ability:${forward.id}`,
    otherSheet: undefined,
    sharedWithDropped: undefined,
    noSheet: undefined,
  })
})

it('keeps a Detachment the identity marks absent from the build as absent', () => {
  const absent = { kind: 'detachment', id: 'space-marines.tactical-brethren', name: 'Tactical Brethren', absent: true as const }
  const compact = compacted([record], 'MFM 1.4', [absent])
  expect(compact.detachments).toEqual([
    {
      id: absent.id,
      name: 'Tactical Brethren',
      absent: true,
      stratagems: [],
      stratagemsUnlisted: [],
      enhancements: [],
      enhancementsUnlisted: [],
    },
  ])
})

it('keeps each stat line’s base, its models named, and one no source prints or of an unknown form as none', () => {
  const profile = (id: string, data: unknown) => ({ kind: 'unit-profile', id, aliases: [], category: 'profiles', data })
  const compact = compacted([
    record,
    roster('unit', 'tyranids.neurogaunts', { sizes: [11] }),
    roster('model', 'tyranids.neurogaunts.nodebeast', { unit: 'tyranids.neurogaunts', min: 1, max: 1 }, 'Neurogaunt Nodebeast'),
    roster('model', 'tyranids.neurogaunts.neurogaunt', { unit: 'tyranids.neurogaunts', min: 10, max: 10 }, 'Neurogaunt'),
    profile('tyranids.neurogaunts', {
      unit: 'tyranids.neurogaunts',
      baseSize: {
        byModel: [
          { models: ['tyranids.neurogaunts.nodebeast'], size: { diameter: 28.5 } },
          { models: ['tyranids.neurogaunts.neurogaunt'], size: { diameter: 25 } },
        ],
      },
    }),
    roster('unit', 'unaligned-forces.bastion', { sizes: [1] }),
    profile('unaligned-forces.bastion', { unit: 'unaligned-forces.bastion', gaps: [{ field: 'baseSize', reason: 'no-source' }] }),
    roster('unit', 'necrons.monolith', { sizes: [1] }),
    profile('necrons.monolith', { unit: 'necrons.monolith', baseSize: { models: { crew: { diameter: 32 } } } }),
  ])
  const { units } = compact
  expect([units['tyranids.neurogaunts'].bases, units['unaligned-forces.bastion'].bases, units['necrons.monolith'].bases]).toEqual([
    [
      {
        size: {
          byModel: [
            { models: ['Neurogaunt Nodebeast'], size: { diameter: 28.5 } },
            { models: ['Neurogaunt'], size: { diameter: 25 } },
          ],
        },
      },
    ],
    [{ size: null }],
    [{ size: null }],
  ])
})

it('keeps what a datasheet shows of a unit, its models and wargear named, under its BSData alias', () => {
  const compact = compacted([
    record,
    { ...roster('unit', 'necrons.ghost-ark', { sizes: [1] }), aliases: ['bsdata.aa11.bb22'] },
    roster(
      'model',
      'necrons.ghost-ark.ghost-ark',
      { unit: 'necrons.ghost-ark', min: 1, max: 1, wargear: { 'necrons.ghost-ark.gauss-flayer-array': 2 } },
      'Ghost Ark',
    ),
    roster('wargear', 'necrons.ghost-ark.gauss-flayer-array', {}, 'Gauss flayer array'),
    {
      kind: 'transport-profile',
      id: 'necrons.ghost-ark',
      aliases: [],
      category: 'profiles',
      data: { unit: 'necrons.ghost-ark', capacity: { loads: [[{ count: 'models', limit: 10, selectors: ['NECRON WARRIORS'] }]] } },
    },
  ])
  expect([compact.entries['unit:necrons.ghost-ark'], compact.units['necrons.ghost-ark']]).toEqual([
    ['bsdata.aa11.bb22'],
    {
      sizes: [1],
      models: [{ name: 'Ghost Ark', min: 1, max: 1, wargear: [['Gauss flayer array', 2]] }],
      options: [],
      transport: { loads: [[{ count: 'models', limit: 10, selectors: ['NECRON WARRIORS'] }]] },
    },
  ])
})

// A datasheet prints the capacity as "or 6 with an Explorator Augury Web", so the served unit names what changes it.
it('names the wargear and model a transport carries less with, as a Land Raider Proteus with an Explorator Augury Web', () => {
  const unit = 'adeptus-astartes.land-raider-proteus'
  const pool = (limit: number) => ({ count: 'models', limit, selectors: ['ADEPTUS ASTARTES INFANTRY'] })
  const compact = compacted([
    record,
    roster('unit', unit, { sizes: [1] }),
    roster('model', `${unit}.land-raider-proteus`, { unit, min: 1, max: 1 }, 'Land Raider Proteus'),
    roster('model', `${unit}.command-crew`, { unit, min: 0, max: 1 }, 'Command crew'),
    roster('wargear', `${unit}.explorator-augury-web`, {}, 'Explorator Augury Web'),
    {
      kind: 'transport-profile',
      id: unit,
      aliases: [],
      category: 'profiles',
      data: {
        unit,
        capacity: {
          loads: [[pool(12)]],
          whenEquipped: [
            { wargear: `${unit}.explorator-augury-web`, pool: pool(6) },
            { model: `${unit}.command-crew`, pool: pool(10) },
          ],
        },
      },
    },
  ])
  expect(compact.units[unit].transport).toEqual({
    loads: [[pool(12)]],
    whenEquipped: [
      { wargear: 'Explorator Augury Web', pool: pool(6) },
      { model: 'Command crew', pool: pool(10) },
    ],
  })
})

// The Sokar-pattern Stormbird's Rhino rides in its 55 places, at most one of them.
it('keeps a capped allowance, as a Sokar-pattern Stormbird carries one Rhino', () => {
  const unit = 'space-marines.sokar-pattern-stormbird'
  const capacity = {
    loads: [
      [{ count: 'models', limit: 55, selectors: ['ADEPTUS ASTARTES INFANTRY', 'RHINO'], upTo: [{ limit: 1, selectors: ['RHINO'] }] }],
    ],
    space: [{ selectors: ['RHINO'], size: 25 }],
  }
  const compact = compacted([
    record,
    roster('unit', unit, { sizes: [1] }),
    roster('model', `${unit}.sokar-pattern-stormbird`, { unit, min: 1, max: 1 }, 'Sokar-pattern Stormbird'),
    { kind: 'transport-profile', id: unit, aliases: [], category: 'profiles', data: { unit, capacity } },
  ])
  expect(compact.units[unit].transport).toEqual(capacity)
})

it('keeps the models a transport seats by their Wounds, and names those it sizes by ID', () => {
  const unit = 'astra-militarum.arvus-lighter'
  const team = 'astra-militarum.death-korps-grenadier-squad.heavy-weapons-team'
  const loads = [[{ count: 'models', limit: 12, selectors: ['INFANTRY'], byWounds: [{ limit: 2, selectors: ['DREADNOUGHT'] }] }]]
  const compact = compacted([
    record,
    roster('unit', unit, { sizes: [1] }),
    roster('model', `${unit}.arvus-lighter`, { unit, min: 1, max: 1 }, 'Arvus Lighter'),
    roster('unit', 'astra-militarum.death-korps-grenadier-squad', { sizes: [9] }),
    roster('model', team, { unit: 'astra-militarum.death-korps-grenadier-squad', min: 0, max: 1 }, 'Heavy Weapons Team'),
    {
      kind: 'transport-profile',
      id: unit,
      aliases: [],
      category: 'profiles',
      data: { unit, capacity: { loads, modelSpace: [{ models: [team], size: 2 }] } },
    },
  ])
  expect(compact.units[unit].transport).toEqual({ loads, modelSpace: [{ models: ['Heavy Weapons Team'], size: 2 }] })
})

it('keeps every spelling the localisation gives a unit, its pieces, a Detachment and a force disposition, English first', () => {
  const entries = [
    { kind: 'unit', id: 'necrons.tomb-blades', name: 'Tomb Blades', aliases: ['bsdata.aa11.bb22'] },
    { kind: 'model', id: 'necrons.tomb-blades.tomb-blade', name: 'Tomb Blade', references: [{ kind: 'unit', id: 'necrons.tomb-blades' }] },
    // Offered only through a bundle, so only its ID places it under the unit.
    { kind: 'wargear', id: 'necrons.tomb-blades.particle-beamer', name: 'Particle Beamer' },
    { kind: 'detachment', id: 'necrons.pantheon-of-woe', name: 'Pantheon of Woe' },
  ]
  rebuild(
    [
      record,
      {
        kind: 'mission-pack',
        id: 'test-pack',
        aliases: [],
        category: 'mission-packs',
        data: missionPack({ dispositions: [{ id: 'test-pack.take-and-hold', name: 'Take and Hold', aliases: [] }] }),
      },
    ],
    'MFM 1.6',
    entries,
    {
      es: [
        { kind: 'disposition', id: 'test-pack.take-and-hold', display: 'Ocupar y mantener' },
        { kind: 'unit', id: 'necrons.tomb-blades', display: 'Cuchillas sepulcrales' },
        { kind: 'wargear', id: 'necrons.tomb-blades.particle-beamer', display: 'Haz de partículas' },
        { kind: 'detachment', id: 'necrons.pantheon-of-woe', display: 'Panteón de la Aflicción' },
      ],
      fr: [{ kind: 'unit', id: 'necrons.tomb-blades', display: 'Lames Tombales', aliases: [{ name: 'Lame-tombeaux' }] }],
      it: [{ kind: 'model', id: 'necrons.tomb-blades.tomb-blade', display: 'Lama Tombale con raggio a particelle.' }],
    },
  )
  expect(vsDataReleaseErrors(directory)).toEqual([])
  const compact = snapshot()
  expect(compact.names).toEqual({
    factions: [],
    detachments: { 'necrons.pantheon-of-woe': ['Pantheon of Woe', 'Panteón de la Aflicción'] },
    enhancements: [],
    dispositions: [['Take and Hold', 'Ocupar y mantener']],
    units: {
      'necrons.tomb-blades': {
        name: ['Tomb Blades', 'Cuchillas sepulcrales', 'Lames Tombales', 'Lame-tombeaux'],
        pieces: [['Particle Beamer', 'Haz de partículas']],
      },
    },
    abilities: { 'necrons.test.phase-shift': 'Move' },
  })
})

it('keeps the app data build the release names, which an import compares an export’s data version with', () => {
  const manifest = path.join(directory, 'manifest.json')
  const parsed = JSON.parse(fs.readFileSync(manifest, 'utf8'))
  parsed.categories[0].sources = [{ revision: 'data build 981' }]
  fs.writeFileSync(manifest, JSON.stringify(parsed))
  const compact = snapshot()
  expect(compact.dataBuild).toBe(981)
})

it('keeps a unit the identity aliases to a BSData entry, with no roster record, as a unit with nothing to show', () => {
  const devotee = { kind: 'unit', id: 'adepta-sororitas.inspiring-devotee', name: 'Inspiring Devotee', aliases: ['bsdata.68a5.7e40'] }
  const compact = compacted([record], 'MFM 1.6', [devotee])
  expect([compact.entries['unit:adepta-sororitas.inspiring-devotee'], compact.units['adepta-sororitas.inspiring-devotee']]).toEqual([
    ['bsdata.68a5.7e40'],
    { sizes: [], models: [], options: [] },
  ])
})

it('keeps the choices a unit’s models start with where they differ, by the option they are of', () => {
  const unit = 'adeptus-mechanicus.servitor-battleclade'
  const compact = compacted([
    record,
    roster('unit', unit, {
      sizes: [9],
      defaults: { [`${unit}.gun-servitor-wargear`]: { [`${unit}.heavy-arc-rifle`]: 1, [`${unit}.heavy-bolter`]: 1 } },
    }),
    roster('roster-option', `${unit}.gun-servitor-wargear`, {
      unit,
      carrier: `${unit}.gun-servitor`,
      choose: { min: 1, max: 1 },
      choices: [`${unit}.heavy-bolter`, `${unit}.heavy-arc-rifle`],
    }),
    roster('model', `${unit}.gun-servitor`, { unit, min: 2, max: 2, wargear: {} }, 'Gun Servitor'),
    roster('wargear', `${unit}.heavy-bolter`, {}, 'Heavy bolter'),
    roster('wargear', `${unit}.heavy-arc-rifle`, {}, 'Heavy arc rifle'),
  ])
  expect(compact.units[unit].options[0].defaults).toEqual([
    ['Heavy arc rifle', 1],
    ['Heavy bolter', 1],
  ])
})

it('keeps a limit a unit puts on several options together as a shared cap on each, as a Voidreaver squad’s special weapons', () => {
  const unit = 'aeldari.corsair-voidreavers'
  const option = (id: string, replaces: Record<string, number>) =>
    roster('roster-option', `${unit}.${id}`, {
      unit,
      carrier: `${unit}.voidreaver`,
      per: 'carrier',
      choose: { min: 0, max: 1 },
      choices: [`${unit}.blaster`, `${unit}.shredder`],
      replaces,
    })
  const compact = compacted([
    record,
    roster('unit', unit, {
      sizes: [5, 10],
      optionGroups: [
        { max: 1, per: { models: 5 }, options: [{ option: `${unit}.sword` }, { option: `${unit}.pistol`, choices: [`${unit}.blaster`] }] },
      ],
    }),
    option('sword', { [`${unit}.power-sword`]: 1 }),
    option('pistol', { [`${unit}.shuriken-pistol`]: 1 }),
    roster('model', `${unit}.voidreaver`, { unit, min: 5, max: 10, wargear: {} }, 'Corsair Voidreaver'),
    roster('wargear', `${unit}.blaster`, {}, 'Blaster'),
    roster('wargear', `${unit}.shredder`, {}, 'Shredder'),
  ])
  expect(compact.units[unit].options.map((kept: { caps?: unknown }) => kept.caps)).toEqual([
    [{ choices: ['Blaster'], max: 1, perModels: 5, shared: true }],
    [{ choices: ['Blaster', 'Shredder'], max: 1, perModels: 5, shared: true }],
  ])
})

describe('the words a served option gives the reference page and the builder', () => {
  const unit = 'host.squad'
  const option = (id: string, data: Record<string, unknown>) =>
    roster('roster-option', `${unit}.${id}`, { unit, carrier: `${unit}.trooper`, per: 'carrier', choose: { min: 0, max: 1 }, ...data })
  const wargear = (...names: string[]) => names.map((name) => roster('wargear', `${unit}.${name.toLowerCase()}`, {}, name))
  /** The unit as the server serves it once the release is compacted. */
  function servedUnit(unitData: Record<string, unknown>, options: ReturnType<typeof option>[], models = { min: 5, max: 10 }) {
    const compact = compacted([
      record,
      roster('unit', unit, { faction: 'host', keywords: [], ...unitData }),
      roster('model', `${unit}.trooper`, { unit, ...models, wargear: { [`${unit}.bolter`]: 1 } }, 'Trooper'),
      ...options,
      ...wargear('Bolter', 'Flamer', 'Melta', 'Banner', 'Plasma', 'Pistol'),
    ])
    // Read through the schema the server parses the snapshot with, so a field it drops loses its words here too.
    return vsDataUnitSchema.parse(compact.units[unit])
  }
  const plain = (blocks: RuleSummaryBlock[]) =>
    blocks
      .flatMap((block) => ('paragraph' in block ? [block.paragraph] : block.items))
      .map((runs) => runs.map((run) => run.text).join(''))
      .join(' ')
  /**
   * Each of the unit's options as `unitOption` words it from the compacted release, one plain string each, then each limit
   * the unit's options share, which it says once.
   */
  function optionWords(unitData: Record<string, unknown>, options: ReturnType<typeof option>[], models?: { min: number; max: number }) {
    const served = servedUnit(unitData, options, models)
    return [...served.options.map((offered) => plain(unitOption(offered, served.sharedLimits))), ...(served.sharedLimits ?? [])]
  }
  const flamer = { choices: [`${unit}.flamer`], replaces: { [`${unit}.bolter`]: 1 } }
  // As a Canoness's: one choice of her pistols, and one of every weapon she can take.
  const canoness = {
    unitData: {
      sizes: [1],
      optionGroups: [
        { max: 1, options: [{ option: `${unit}.flamer` }, { option: `${unit}.melta` }] },
        { max: 1, options: [{ option: `${unit}.flamer` }, { option: `${unit}.melta` }, { option: `${unit}.banner` }] },
      ],
    },
    options: [
      option('flamer', flamer),
      option('melta', { choices: [`${unit}.melta`], replaces: { [`${unit}.bolter`]: 1 } }),
      option('banner', { choices: [`${unit}.banner`] }),
    ],
    models: { min: 1, max: 1 },
  }

  it.each<{
    limit: string
    unitData: Record<string, unknown>
    options: ReturnType<typeof option>[]
    models?: { min: number; max: number }
    words: string[]
  }>([
    {
      limit: 'a maximum the unit’s size sets',
      unitData: { sizes: [5, 6, 7, 8, 9, 10] },
      options: [
        option('flamer', {
          ...flamer,
          caps: [{ choices: [`${unit}.flamer`], max: 2, bySize: [5, 6, 7].map((size) => ({ size, max: 1 })) }],
        }),
      ],
      words: ['Each Trooper can take Flamer in place of Bolter. At most 2 Flamer (1 in a unit of 5–7 models).'],
    },
    {
      limit: 'a choice every model takes alike',
      unitData: { sizes: [5, 10] },
      options: [option('special', { choices: [`${unit}.flamer`, `${unit}.melta`], replaces: { [`${unit}.bolter`]: 1 }, uniform: true })],
      words: ['Each Trooper can take Flamer or Melta in place of Bolter. Every Trooper takes the same one, or none does.'],
    },
    {
      limit: 'a choice the unit must take first',
      unitData: { sizes: [5, 10] },
      options: [
        option('flamer', flamer),
        option('banner', { choices: [`${unit}.banner`], requires: { option: `${unit}.flamer`, choices: [`${unit}.flamer`] } }),
      ],
      words: ['Each Trooper can take Banner. Only for a unit that takes Flamer.', 'Each Trooper can take Flamer in place of Bolter.'],
    },
    {
      limit: 'one choice across several options',
      unitData: { sizes: [5, 10], optionGroups: [{ max: 1, options: [{ option: `${unit}.flamer` }, { option: `${unit}.banner` }] }] },
      options: [option('flamer', flamer), option('banner', { choices: [`${unit}.banner`] })],
      words: [
        'Each Trooper can take Banner. Counts towards the shared limit below.',
        'Each Trooper can take Flamer in place of Bolter. Counts towards the shared limit below.',
        'At most 1 Flamer or Banner, across the unit’s options.',
      ],
    },
    {
      limit: 'two one-of groups that overlap across several options',
      ...canoness,
      words: [
        'Each Trooper can take Banner. Counts towards shared limit 2 below.',
        'Each Trooper can take Flamer in place of Bolter. Counts towards shared limits 1 and 2 below.',
        'Each Trooper can take Melta in place of Bolter. Counts towards shared limits 1 and 2 below.',
        'At most 1 Flamer or Melta, across the unit’s options.',
        'At most 1 Flamer, Melta or Banner, across the unit’s options.',
      ],
    },
    {
      limit: 'an option one of several models takes once',
      unitData: { sizes: [5, 10] },
      options: [option('banner', { choices: [`${unit}.banner`], per: undefined })],
      words: ['One Trooper can take Banner.'],
    },
  ])('says $limit', ({ unitData, options, models, words }) => {
    expect(optionWords(unitData, options, models)).toEqual(words)
  })

  it('says each shared limit in full on a builder row, which shows its option alone', () => {
    const served = servedUnit(canoness.unitData, canoness.options, canoness.models)
    expect(optionsWithSharedLimits(served).map((offered) => plain(unitOption(offered)))).toEqual([
      'Each Trooper can take Banner. At most 1 Flamer, Melta or Banner, across the unit’s options.',
      'Each Trooper can take Flamer in place of Bolter. At most 1 Flamer or Melta, across the unit’s options. At most 1 Flamer, Melta or Banner, across the unit’s options.',
      'Each Trooper can take Melta in place of Bolter. At most 1 Flamer or Melta, across the unit’s options. At most 1 Flamer, Melta or Banner, across the unit’s options.',
    ])
  })

  it('still says each shared limit on its options to a client older than sharedLimits, whose schema drops it', () => {
    const { options } = servedUnit(canoness.unitData, canoness.options, canoness.models)
    expect(options.map(({ shares: _dropped, ...offered }) => plain(unitOption(offered)))).toEqual([
      'Each Trooper can take Banner. At most 1 Flamer, Melta or Banner, across the unit’s options.',
      'Each Trooper can take Flamer in place of Bolter. At most 1 Flamer or Melta, across the unit’s options. At most 1 Flamer, Melta or Banner, across the unit’s options.',
      'Each Trooper can take Melta in place of Bolter. At most 1 Flamer or Melta, across the unit’s options. At most 1 Flamer, Melta or Banner, across the unit’s options.',
    ])
  })

  it('numbers the shared limits from the first a stated option points to, past one only unstated options share', () => {
    // Plasma and Pistol have a maximum the unit's size sets, which has no words, so the group listed first goes unsaid.
    const bySize = { bySize: [{ size: 1, min: 0, max: 1 }] }
    const served = servedUnit(
      {
        ...canoness.unitData,
        optionGroups: [
          { max: 1, options: [{ option: `${unit}.plasma` }, { option: `${unit}.pistol` }] },
          ...canoness.unitData.optionGroups,
        ],
      },
      [
        ...canoness.options,
        option('plasma', { choices: [`${unit}.plasma`], ...bySize }),
        option('pistol', { choices: [`${unit}.pistol`], ...bySize }),
      ],
      canoness.models,
    )
    expect(served.sharedLimits).toEqual([
      'At most 1 Flamer or Melta, across the unit’s options.',
      'At most 1 Flamer, Melta or Banner, across the unit’s options.',
    ])
    expect(served.options.filter(({ shares }) => shares).map((offered) => plain(unitOption(offered, served.sharedLimits)))).toEqual([
      'Each Trooper can take Banner. Counts towards shared limit 2 below.',
      'Each Trooper can take Flamer in place of Bolter. Counts towards shared limits 1 and 2 below.',
      'Each Trooper can take Melta in place of Bolter. Counts towards shared limits 1 and 2 below.',
    ])
  })
})

it('names the swap an option also takes the place of, where a fuller option offers the same choices', () => {
  const unit = 'aeldari.corsair-voidreavers'
  const base = { unit, carrier: `${unit}.voidreaver`, per: 'carrier', choose: { min: 0, max: 1 } }
  const compact = compacted([
    record,
    roster('unit', unit, { sizes: [5, 10] }),
    roster('roster-option', `${unit}.sword`, {
      ...base,
      choices: [`${unit}.blaster`, `${unit}.shredder`],
      replaces: { [`${unit}.power-sword`]: 1 },
    }),
    roster('roster-option', `${unit}.kit`, {
      ...base,
      choices: [`${unit}.shuriken-rifle`, `${unit}.shuriken-cannon`, `${unit}.shredder`, `${unit}.blaster`],
      replaces: { [`${unit}.power-sword`]: 1, [`${unit}.shuriken-pistol`]: 1 },
      caps: [{ choices: [`${unit}.shuriken-cannon`], max: 1, per: { models: 10 } }],
    }),
    roster('model', `${unit}.voidreaver`, { unit, min: 5, max: 10, wargear: {} }, 'Corsair Voidreaver'),
    ...[
      ['blaster', 'Blaster'],
      ['shredder', 'Shredder'],
      ['shuriken-rifle', 'Shuriken rifle'],
      ['shuriken-cannon', 'Shuriken cannon'],
      ['power-sword', 'Power sword'],
      ['shuriken-pistol', 'Shuriken pistol'],
    ].map(([id, name]) => roster('wargear', `${unit}.${id}`, {}, name)),
  ])
  expect(compact.units[unit].options.map((kept: { via?: unknown }) => kept.via)).toEqual([
    undefined,
    [
      {
        choices: ['Shuriken rifle'],
        replaces: [
          ['Power sword', 1],
          ['Shuriken pistol', 1],
        ],
      },
    ],
  ])
})

it('keeps each invulnerable save a unit’s profiles print, a model’s own by its name, a condition by its summary', () => {
  const profile = (id: string, data: unknown, name = id) => ({ kind: 'unit-profile', id, name, aliases: [], category: 'profiles', data })
  const compact = compacted([
    record,
    profile('drukhari.wyches', {
      unit: 'drukhari.wyches',
      invulnerableSave: { roll: 6, against: 'ranged', conditional: true, summary: 'Against melee attacks, this save is 4+.' },
    }),
    profile(
      'adepta-sororitas.repentia-squad.repentia-superior',
      { unit: 'adepta-sororitas.repentia-squad', invulnerableSave: { roll: 6 } },
      'Repentia Superior',
    ),
  ])
  expect([
    compact.units['drukhari.wyches'].invulnerableSaves,
    compact.units['adepta-sororitas.repentia-squad'].invulnerableSaves,
    compact.records.find((kept: { kind: string }) => kept.kind === 'unit-profile')?.summary,
    // A condition's summary keeps the official source its profile was checked against.
    compact.records.find((kept: { kind: string }) => kept.kind === 'unit-profile')?.source,
  ]).toEqual([
    [{ profile: 'drukhari.wyches', roll: 6, against: 'ranged', conditional: true, condition: 'drukhari.wyches' }],
    [{ profile: 'adepta-sororitas.repentia-squad.repentia-superior', model: 'Repentia Superior', roll: 6 }],
    'Against melee attacks, this save is 4+.',
    { title: 'An app build' },
  ])
})

it('keeps for each unit a shared record names the shared abilities it is one of', () => {
  const unit = (id: string) => ({ kind: 'unit', id, name: id, aliases: [`bsdata.${id.length}`] })
  const damaged = {
    kind: 'ability',
    id: 'shared.land-raider.damaged',
    name: 'Damaged',
    references: [
      { kind: 'unit', id: 'space-marines.land-raider' },
      { kind: 'core-rule', id: 'hit-rolls' },
    ],
  }
  const compact = compacted([record], 'MFM 1.6', [unit('space-marines.land-raider'), unit('space-marines.rhino'), damaged])
  expect([compact.units['space-marines.land-raider'].shared, compact.units['space-marines.rhino'].shared]).toEqual([
    ['shared.land-raider.damaged'],
    undefined,
  ])
})

it('keeps every save a profile holds, as one against ranged attacks and another against melee', () => {
  const profile = {
    kind: 'unit-profile',
    id: 'drukhari.wyches',
    name: 'Wyches',
    aliases: [],
    category: 'profiles',
    data: {
      unit: 'drukhari.wyches',
      invulnerableSave: [
        { roll: 6, against: 'ranged' },
        { roll: 4, against: 'melee' },
      ],
    },
  }
  const compact = compacted([record, profile])
  expect(compact.units['drukhari.wyches'].invulnerableSaves).toEqual([
    { profile: 'drukhari.wyches', roll: 6, against: 'ranged' },
    { profile: 'drukhari.wyches', roll: 4, against: 'melee' },
  ])
})

it('keeps each datasheet and ability profile the identity marks absent from the rules version, by BSData ids', () => {
  const ancient = { kind: 'unit', id: 'blood-angels.ancient', name: 'Ancient', aliases: ['bsdata.cd69.af58'] }
  const banner = {
    kind: 'ability',
    id: 'blood-angels.ancient.astartes-banner',
    name: 'Astartes Banner',
    aliases: ['bsdata.4873.a8a2'],
    absent: true as const,
    references: [{ kind: 'unit', id: 'blood-angels.ancient' }],
  }
  const compact = compacted([record], 'MFM 1.4', [ancient, banner])
  expect(compact.absentAbilities).toEqual([['cd69-af58', '4873-a8a2']])
})

it('keeps an absent ability with no BSData alias by its datasheet and name, as several absent rows sharing one have none', () => {
  const ancient = { kind: 'unit', id: 'blood-angels.ancient', name: 'Ancient', aliases: ['bsdata.cd69.af58'] }
  const banner = {
    kind: 'ability',
    id: 'blood-angels.ancient.astartes-banner',
    name: 'Astartes Banners',
    absent: true as const,
    references: [{ kind: 'unit', id: 'blood-angels.ancient' }],
  }
  const compact = compacted([record], 'MFM 1.4', [ancient, banner])
  expect(compact.absentAbilityNames).toEqual([['cd69-af58', 'astarte-banner']])
})

it('keeps each detachment rule the identity marks absent from the rules version, by detachment and abilityKey', () => {
  const wrath = {
    kind: 'ability',
    id: 'space-marines.ironstorm-spearhead.armoured-wrath',
    name: 'Armoured Wrath',
    absent: true as const,
    references: [{ kind: 'detachment', id: 'space-marines.ironstorm-spearhead' }],
  }
  const compact = compacted([record], 'MFM 1.4', [wrath])
  expect(compact.absentDetachmentRules).toEqual([['space-marines.ironstorm-spearhead', 'armoured-wrath']])
})

it('reads a complete record with no summary of its own, as a mission card is, as having none', () => {
  const compact = compacted([record, { ...record, id: 'necrons.test.card', summary: undefined, data: { text: 'none' } }])
  expect(compact.records.map(({ id }: { id: string }) => id)).toEqual(['necrons.test.phase-shift'])
})

it('reads a record whose summary VS Data holds as unresolved as having none', () => {
  const compact = compacted([
    record,
    { ...record, id: 'necrons.test.held', summary: undefined, data: { summary: { unresolved: 'Repeated the official wording.' } } },
  ])
  expect(compact.records.map(({ id }: { id: string }) => id)).toEqual(['necrons.test.phase-shift'])
})

it('keeps each record’s effect blocks beside its summaries, naming the rules they reference', () => {
  const ability = {
    ...record,
    data: {
      facts: {
        format: 'vs-data-facts',
        version: '1',
        fields: { reminder: { timings: [{ at: 'turn-start', turn: 'own' }] }, references: [{ kind: 'core-ability', id: 'deep-strike' }] },
      },
    },
  }
  const { effects } = compacted([ability], 'MFM 1.6', [{ kind: 'core-ability', id: 'deep-strike', name: 'Deep Strike' }])
  expect(effects).toEqual({
    'ability:necrons.test.phase-shift': { reminder: { timings: [{ at: 'turn-start', turn: 'own' }] }, references: ['Deep Strike'] },
  })
})

it('joins option activations only to their menu and reads earlier saved labels', () => {
  const menu = { kind: 'ability', id: 'test.stances' }
  const first = { id: 'first', label: 'New stance', aliases: ['Old stance'] }
  const second = { id: 'second', label: 'Second stance' }
  const combat = (choices: object[]) => ({
    readings: [{ choices, default: 1 }],
    trees: [[{ reading: 0 }]],
    contexts: { 'own.one.known': 0 },
  })
  const options = combat([
    { option: first.label, conditions: [], effects: [{ role: 'attacker', attacks: ['melee'], rolls: { hitModifier: 1 } }] },
    { option: second.label, conditions: [], effects: [{ role: 'attacker', attacks: ['melee'], rolls: { woundModifier: 1 } }] },
  ])
  const legacyNames = ['Different activation spelling', second.label]
  const activation = combat([{ conditions: [], effects: [{ role: 'attacker', attacks: ['melee'], activates: legacyNames }] }])
  const activator = {
    combat: activation,
    options: { picks: [{ rule: menu, to: 'unit', options: [first.label] }] },
    optionIdentity: {
      links: [
        {
          rule: menu,
          options: [{ id: first.id, label: first.label }],
          activates: [{ id: first.id, label: legacyNames[0] }, second],
        },
      ],
      alert: { rule: menu, id: first.id },
      requiresOption: { rule: menu, id: second.id },
    },
  }
  const { effects } = compacted([
    statingRecord(menu.id, {
      combat: options,
      optionIdentity: { choices: [first, second] },
      statuses: { gives: [{ status: 'READY', to: 'unit', when: { phase: 'command', start: true, turn: 'own' } }] },
    }),
    statingRecord('test.other-stances', { combat: options }),
    statingRecord('test.activator', activator),
    statingRecord('test.legacy-activator', {
      combat: combat([{ conditions: [], effects: [{ role: 'attacker', attacks: ['melee'], activates: [first.label] }] }]),
      options: { picks: [{ rule: menu, to: 'unit' }] },
    }),
    statingRecord('test.reopen-menu', { references: [menu], statuses: { gives: [{ status: 'READY', to: 'unit', optional: true }] } }),
  ])
  const ruleOf = (id: string): CombatRule => ({
    id,
    vsDataId: id,
    name: id,
    source: id,
    description: '',
    scope: 'unit',
    reading: textFactsOfVsData(effects[`ability:${id}`]).combat!.leaves[0],
  })
  const [target, other, giver] = [ruleOf(menu.id), ruleOf('test.other-stances'), ruleOf('test.activator')]
  const choices = battleChoices([target, other, giver])
  expect(choices.find(({ rule }) => rule === target)?.together?.labels).toEqual([first.label, second.label])
  expect(choices.find(({ rule }) => rule === other)?.together).toBeUndefined()
  expect(
    savedBattleChoice(
      choices.find(({ rule }) => rule === target)!,
      ['Old stance'],
    ),
  ).toEqual([first.label])
  const legacy = { ...ruleOf('test.legacy-activator'), choiceTargets: [{ rule: menu.id, ruleRecord: `ability:${menu.id}` }] }
  const active = activeCombatRules([target, other, giver, legacy], { [combatRuleKey(giver)]: 1 })
  expect(active.find(({ vsDataId }) => vsDataId === menu.id)?.effects).toHaveLength(2)
  expect(active.find(({ vsDataId }) => vsDataId === other.vsDataId)?.effects).toHaveLength(1)

  const kept = effects['ability:test.activator']
  expect(textFactsOfVsData(kept).alertOption).toEqual({ ruleRecord: 'ability:test.stances', optionId: first.id, label: first.label })
  expect(textFactsOfVsData(kept).requiresOption).toEqual({
    ruleRecord: 'ability:test.stances',
    optionId: second.id,
    label: second.label,
  })
  expect(textFactsOfVsData(effects['ability:test.stances']).recordsUnitOption).toBe(true)
  expect(textFactsOfVsData(effects['ability:test.other-stances']).recordsUnitOption).toBeUndefined()
  expect(textFactsOfVsData(effects['ability:test.reopen-menu']).reopensUnitOptions).toEqual(['ability:test.stances'])
  expect(kept.combat).toEqual(activation)
  expect(kept.options.picks[0].options).toEqual([first.label])
  expect(giver.reading?.compiled?.choices[0]?.effects[0]?.activates).toEqual(legacyNames)
  expect(textFactsOfVsData(kept).choicePicks).toMatchObject([{ ruleRecord: 'ability:test.stances', options: [first.label] }])
})

it('joins indexed choices and activations after the printed labels change', () => {
  const menu = { kind: 'ability', id: 'test.menu' }
  const otherMenu = { kind: 'ability', id: 'test.other-menu' }
  const optionRef = { rule: menu, id: 'one' }
  const combat = (choice: object) => ({
    readings: [{ choices: [choice], default: 1 }],
    trees: [[{ reading: 0 }]],
    contexts: { 'own.one.known': 0 },
  })
  const menuCombat = combat({
    option: 'Renamed in combat',
    conditions: [{ kind: 'option' }],
    effects: [{ role: 'attacker', attacks: ['melee'], rolls: { hitModifier: 1 } }],
  })
  const activator = combat({
    conditions: [],
    effects: [
      { role: 'attacker', attacks: ['melee'] },
      { role: 'attacker', attacks: ['melee'], activates: ['Renamed activation'] },
    ],
  })
  const { effects } = compacted([
    statingRecord(menu.id, {
      combat: menuCombat,
      optionIdentity: { choices: [{ id: optionRef.id, label: 'Renamed on the menu' }] },
      combatMetadata: [{ reading: 0, choice: 0, optionRef }],
    }),
    statingRecord(otherMenu.id, {
      combat: menuCombat,
      optionIdentity: { choices: [{ id: optionRef.id, label: 'Renamed on the menu' }] },
      combatMetadata: [{ reading: 0, choice: 0, optionRef: { ...optionRef, rule: otherMenu } }],
    }),
    statingRecord('test.giver', {
      combat: activator,
      combatMetadata: [{ reading: 0, choice: 0, effects: [{ index: 1, activatesOptions: [optionRef] }] }],
    }),
  ])
  const ruleOf = (id: string): CombatRule => ({
    id,
    vsDataId: id,
    name: id,
    source: id,
    description: '',
    scope: 'unit',
    reading: textFactsOfVsData(effects[`ability:${id}`]).combat!.leaves[0],
  })
  const [target, other, giver] = [ruleOf(menu.id), ruleOf(otherMenu.id), ruleOf('test.giver')]
  const active = activeCombatRules([target, other, giver], {
    [combatRuleKey(target)]: 0,
    [combatRuleKey(other)]: 0,
    [combatRuleKey(giver)]: 1,
  })
  expect(active.find(({ vsDataId }) => vsDataId === menu.id)?.effects).toMatchObject([{ options: { hitModifier: 1 } }])
  expect(active.some(({ vsDataId }) => vsDataId === otherMenu.id)).toBe(false)
  expect(effects['ability:test.giver'].combat).toEqual(activator)
})

it('holds back an effect block Praetorium cannot read as unresolved', () => {
  const fields = { reminder: { timings: [{ at: 'turn-start', turn: 'own', during: 'the battle' }] } }
  expect(effectsOf(fields).reminder).toEqual({
    unresolved: 'Praetorium cannot read this reminder block',
  })
})

it('preserves the incomplete target of a scoped Stratagem without addressed durations', () => {
  const effects = effectsOf({
    combatAttackerScopes: [{ extraAttack: 0, attackerScope: 'all-attackers' }],
    extraAttacks: [{ kind: 'after-destroyed', attack: 'fight', to: 'unit', when: 'after-attacker', lasts: 'phase' }],
    stratagem: { target: { side: 'friendly', entity: 'unit', count: 1, more: true } },
  })
  expect(effects.stratagemCombat).toEqual({ target: 'friendly', targetIncomplete: true })
  expect(textFactsOfVsData(effects).stratagemCombat).toEqual({ target: 'friendly', targetIncomplete: true, duration: 'phase' })
})

it('keeps a Stratagem’s option identity without marking its target as incomplete', () => {
  const menu = { kind: 'ability', id: 'test.stances' }
  const option = { id: 'hold', label: 'Hold' }
  const { effects } = compacted([
    statingRecord(menu.id, {
      combat: {
        readings: [
          {
            choices: [
              {
                option: option.label,
                conditions: [{ kind: 'option' }],
                effects: [{ role: 'attacker', attacks: ['ranged'], weaponAbility: 'LETHAL HITS' }],
              },
            ],
            default: 0,
          },
        ],
        trees: [[{ reading: 0 }]],
        contexts: { 'stratagem-shooting.one.known': 0 },
      },
      combatMetadata: [{ reading: 0, choice: 0, optionRef: { rule: menu, id: option.id } }],
      optionIdentity: { choices: [option] },
      stratagem: { target: { side: 'friendly', entity: 'unit', count: 1, more: true } },
    }),
  ])
  expect(effects['ability:test.stances'].combatMetadata).toEqual([
    { reading: 0, choice: 0, option: { ruleRecord: 'ability:test.stances', optionId: option.id, label: option.label } },
  ])
  expect(textFactsOfVsData(effects['ability:test.stances']).stratagemCombat).toEqual({ target: 'friendly' })
})

it('allows selection-only target remainders only at every incomplete friendly leaf', () => {
  const friendly = { side: 'friendly', entity: 'unit', count: 1 }
  const incomplete = { ...friendly, more: true }
  const first = { alternative: 0, member: 1, scope: 'selection-only' }
  const second = { alternative: 1, scope: 'selection-only' }
  const target = { oneOf: [{ allOf: [friendly, incomplete] }, incomplete] }
  const read = (stratagemTargetRemainders: object[], selected: object = target) =>
    effectsOf({
      combat: { unresolved: 'No reading.' },
      combatAttackerScopes: [{ reading: 0, choice: 0, index: 0, attackerScope: 'all-attackers' }],
      stratagem: { target: selected },
      stratagemTargetRemainders,
    })
  const complete = read([first, second])
  expect(complete.stratagemTargetRemainders).toEqual([first, second])
  expect(textFactsOfVsData(complete).stratagemCombat).toEqual({
    target: 'friendly',
    targetIncomplete: true,
    targetSelectionOnly: true,
  })
  for (const effects of [
    read([first]),
    read([first, { ...second, scope: 'can-affect-effects' }]),
    read([first, { ...second, member: 0 }]),
    read([first, first]),
    read([first, second], { oneOf: [{ allOf: [{ ...friendly, side: 'enemy' }, incomplete] }, incomplete] }),
  ]) {
    expect(textFactsOfVsData(effects).stratagemCombat?.targetSelectionOnly).toBeUndefined()
  }
})

it('keeps local grant addresses beside the original grant block', () => {
  const counterpart = { kind: 'unit', id: 'test.counterpart' }
  const grants = {
    abilities: [{ ability: 'Stealth and Infiltrators', to: 'unit', named: true, statedIn: 'test.giver' }],
    normalized: { abilities: [{ ability: 'Another Gift', to: 'unit', whileAttached: true, counterpart: ['OLD TITLE'] }] },
  }
  const grantIdentities = [
    { grant: 0, localId: 'local-gift' },
    { grant: 0, normalized: true, counterpartUnits: [counterpart] },
  ]
  const effects = effectsOf({ grants, grantIdentities })
  expect(effects.grants).toEqual(grants)
  expect(effects.grantIdentities).toEqual(grantIdentities)
  const facts = textFactsOfVsData(effects)
  expect(facts.unreadEffects).toBeUndefined()
  expect(facts.abilityGrants?.grants).toMatchObject([{ localId: 'local-gift', statedIn: 'test.giver' }])
  expect(facts.normalizedAbilityGrants?.grants).toMatchObject([{ counterpartUnits: [counterpart.id] }])
  expect(parsedAbilityGrants(facts.abilityGrants, false, [], true)).toEqual([
    { name: 'Stealth and Infiltrators', recipient: 'unit', localId: 'local-gift', statedIn: 'test.giver' },
  ])
  expect(parsedAbilityGrants(facts.normalizedAbilityGrants, true, [], true, ['OLD TITLE'], ['test.namesake'])).toEqual([])
  expect(parsedAbilityGrants(facts.normalizedAbilityGrants, true, [], true, ['RENAMED'], [counterpart.id])).toHaveLength(1)
})

it('keeps typed shared placements for the referenced units independently of the ability ID', () => {
  const units = ['test.first', 'test.second'].map((id) => roster('unit', id, { sizes: [1] }))
  const references = units.map(({ kind, id }) => ({ kind, id }))
  const army = { ...record, id: 'test.shared.army', references, data: { ruleType: 'army-rule', sharedBy: { kind: 'army' } } }
  const group = { ...record, id: 'test.group', references, data: { ruleType: 'unit-ability', sharedBy: { kind: 'datasheet-group' } } }
  const release = compacted([...units, army, group])
  expect(release.sharedBy).toEqual({ [army.id]: { kind: 'army' }, [group.id]: { kind: 'datasheet-group' } })
  expect(release.units['test.first'].shared).toEqual(expect.arrayContaining([army.id, group.id]))
  expect(release.units['test.second'].shared).toEqual(expect.arrayContaining([army.id, group.id]))
})

it('uses a grant’s stated menu only when it owns the local choice ID', () => {
  const menu = 'test.menu'
  const grant = (ability: string) => ({ ability, to: 'unit', statedIn: menu })
  const source = statingRecord('test.giver', {
    grants: { abilities: [grant('Renamed gift'), grant('Menu label')] },
    grantIdentities: [
      { grant: 0, localId: 'chosen' },
      { grant: 1, localId: 'inline' },
    ],
  })
  const { effects } = compacted([source, statingRecord(menu, { optionIdentity: { choices: [{ id: 'chosen', label: 'Menu label' }] } })])
  const facts = textFactsOfVsData(effects['ability:test.giver'])
  const grants = parsedAbilityGrants(facts.abilityGrants, false, [], true)
  expect(grants.map((each) => [each.name, grantLocalKey('vs:test.giver', each)])).toEqual([
    ['Renamed gift', 'granted:ability:test.menu:option:chosen'],
    ['Menu label', 'granted:vs:test.giver:local:inline'],
  ])
})

describe('compacting a Stratagem with a linked duration default', () => {
  const rule = { kind: 'core-rule', id: 'units-and-models.persisting-rules-effects' }
  const unresolved = { unresolved: 'The card gives no endpoint.' }
  const scopes = [{ reading: 0, choice: 0, index: 0, attackerScope: 'all-attackers' }]
  const card = {
    ...record,
    references: [rule],
    data: {
      ruleType: 'stratagem',
      ...stating({
        combatMetadata: [
          {
            reading: 0,
            choice: 0,
            effects: [
              { index: 0, lasts: unresolved },
              { index: 1, lasts: unresolved },
              { index: 2, lasts: 'attacks' },
            ],
          },
        ],
        combatAttackerScopes: scopes,
        combatDurationDefaults: {
          rule,
          effects: [
            { reading: 0, choice: 0, index: 0 },
            { reading: 0, choice: 0, index: 2 },
          ],
        },
      }),
    },
  }
  const metadataOf = (records: Parameters<typeof vsDataReleaseFiles>[0]) => compacted(records).effects[`ability:${card.id}`].combatMetadata

  it('uses the phase for a listed unresolved endpoint and keeps unlisted and explicit durations', () => {
    const core = { ...record, ...rule, data: stating({ effectDurationDefault: { preferTriggerPeriod: true, otherwise: 'phase' } }) }
    const compact = compacted([card, core]).effects[`ability:${card.id}`]
    expect(compact.combatAttackerScopes).toEqual(scopes)
    expect(compact.combatMetadata).toEqual([
      {
        reading: 0,
        choice: 0,
        effects: [
          { index: 0, lasts: 'phase' },
          { index: 1, lasts: null },
          { index: 2, lasts: 'attacks' },
        ],
      },
    ])
  })

  it('leaves the endpoint unresolved without the core rule', () => {
    expect(metadataOf([card])).toEqual([
      {
        reading: 0,
        choice: 0,
        effects: [
          { index: 0, lasts: null },
          { index: 1, lasts: null },
          { index: 2, lasts: 'attacks' },
        ],
      },
    ])
  })
})

// An older reader held back the whole options block on `picks` (vs-data#471); one it still can't read is held back so.
it('keeps a pick of another rule’s options under its rule’s name, and holds back one it cannot read', () => {
  const optionsOf = (to: string) => {
    const options = { offered: ['Doctrines'], picks: [{ rule: { kind: 'ability', id: 'space-marines.combat-doctrines' }, to }] }
    const { effects } = compacted([{ ...record, data: stating({ options }) }], 'MFM 1.6', [
      { kind: 'ability', id: 'space-marines.combat-doctrines', name: 'Combat Doctrines' },
    ])
    return effects['ability:necrons.test.phase-shift'].options
  }
  expect([optionsOf('selected-friendly'), optionsOf('enemy')]).toEqual([
    { offered: ['Doctrines'], picks: [{ rule: 'Combat Doctrines', to: 'selected-friendly' }] },
    { unresolved: 'Praetorium cannot read this options block' },
  ])
})

// The pick limits: a reader that did not know one held back the whole options block, its unit picks and allowances too.
it('keeps a rule’s options beside each pick limit, naming every rule a limit is about', () => {
  const doctrines = { kind: 'ability', id: 'space-marines.combat-doctrines' }
  const ownPick = { rule: doctrines, to: 'unit' }
  const unitsPick = {
    rule: doctrines,
    to: 'units',
    recipientKeywords: ['TERMINATOR'],
    with: 'adds',
    options: ['Assault Doctrine'],
    all: true,
    notArmyPick: true,
    rolled: true,
    copies: { ability: 'Strategic Acumen', keywords: ['CAPTAIN'] },
    limit: 'once-per-battle',
    lasts: 'phase',
  }
  const harbingers = {
    choose: 1,
    roll: { count: 2, spends: true, duplicates: 'rerolled' },
    at: [{ at: 'battle-start' }, { at: 'phase-start', phase: 'command', turn: 'own', rounds: [1, 2, 4] }],
    repeat: 'once-per-battle',
    lasts: 'battle',
    stacks: true,
    starts: ['Deathly Terror'],
  }
  const eachRound = { choose: 1, at: [{ at: 'round-start' }], repeat: 'free', lasts: 'battle-round' }
  const limits = {
    selection: { selection: harbingers },
    extraUses: { extraUses: [{ rule: doctrines, options: ['Assault Doctrine'], count: 1, whileArmyHas: ['MARNEUS CALGAR'] }] },
    picks: { picks: [ownPick, unitsPick] },
    overrides: { overrides: [{ rule: doctrines, selection: eachRound }] },
    restricts: { restricts: [{ rule: doctrines, only: ['Assault Doctrine'], units: ['DEATH COMPANY'] }] },
  }
  const existing = { offered: ['Doctrines'], allowances: [{ options: 'Doctrines', extra: 1 }], picks: [ownPick] }
  const records = Object.entries(limits).map(([member, limit]) => ({
    ...record,
    id: `space-marines.test.${member}`,
    name: `Test ${member}`,
    data: stating({ options: { ...existing, ...limit } }),
  }))
  const { effects } = compacted(records, 'MFM 1.6', [{ ...doctrines, name: 'Combat Doctrines' }])
  const read = new Set([
    'offeredOptions',
    'battleChoiceAllowances',
    'choicePicks',
    'choiceSelection',
    'choiceExtraUses',
    'choiceOverrides',
    'choiceRestrictions',
  ])
  const factsOf = (member: string) =>
    Object.fromEntries(
      Object.entries(textFactsOfVsData(effects[`ability:space-marines.test.${member}`])).filter(([fact]) => read.has(fact)),
    )
  const target = { rule: 'Combat Doctrines', ruleRecord: `ability:${doctrines.id}` }
  const own = { ...target, to: 'unit' }
  const kept = { offeredOptions: ['Doctrines'], battleChoiceAllowances: [{ options: 'Doctrines', extra: 1 }], choicePicks: [own] }
  expect(Object.keys(limits).map(factsOf)).toEqual([
    {
      ...kept,
      choiceSelection: {
        ...harbingers,
        at: [{ moment: 'battle-start' }, { moment: 'phase-start', phase: 'command', turn: 'your-turn', rounds: [1, 2, 4] }],
      },
    },
    { ...kept, choiceExtraUses: [{ ...target, options: ['Assault Doctrine'], count: 1, whileArmyHas: ['MARNEUS CALGAR'] }] },
    { ...kept, choicePicks: [own, { ...unitsPick, ...target }] },
    {
      ...kept,
      choiceOverrides: [{ ...target, selection: { ...eachRound, at: [{ moment: 'round-start', phase: null, turn: 'either' }] } }],
    },
    { ...kept, choiceRestrictions: [{ ...target, only: ['Assault Doctrine'], units: ['DEATH COMPANY'] }] },
  ])
})

// Code Chivalric's Oath is a Deed and a Quality, each picked on its own as Read Mission Objectives ends, and Heroes of
// Legend puts its own selection in place (vs-data selection.parts): a reader that refused either held back both blocks.
it('compiles a selection in parts at Read Mission Objectives, and an override of it, inside a whole an older reader takes', () => {
  const code = { kind: 'ability', id: 'imperial-knights.code-chivalric' }
  const oath = {
    choose: 1,
    roll: { count: 1, spends: true, duplicates: 'no-effect' },
    at: [{ at: 'read-mission-objectives' }],
    repeat: 'free',
    lasts: 'until-completed',
    parts: [
      { name: 'Deed', options: ['Deed A', 'Deed B'] },
      { name: 'Quality', options: ['Quality A', 'Quality B'], lasts: 'battle' },
    ],
  }
  const heroes = { ...oath, at: [...oath.at, { at: 'turn-start', turn: 'own' }], repeat: 'once-per-battle', stacks: true }
  const records = [
    {
      ...record,
      ...code,
      name: 'Code Chivalric',
      data: stating({ options: { selection: oath } }),
    },
    {
      ...record,
      id: 'imperial-knights.questoris-companions.heroes-of-legend',
      name: 'Heroes of Legend',
      data: stating({ options: { overrides: [{ rule: code, selection: heroes }] } }),
    },
  ]
  const { effects } = compacted(records, 'MFM 1.7')
  const facts = (id: string) => {
    const { choiceSelection, choiceOverrides } = textFactsOfVsData(effects[`ability:${id}`])
    return { choiceSelection, choiceOverrides }
  }
  // Praetorium takes every moment before the first battle round from round 1, so it reads Read Mission Objectives as
  // battle formations, the moment a reader before it knows. Around the parts, each with its own pick, the whole is what a
  // bundle from before parts reads of these facts once it strips them: both parts' picks at once, no roll, for the battle.
  const parts = [
    { name: 'Deed', options: ['Deed A', 'Deed B'], choose: 1, roll: oath.roll, lasts: 'until-completed' },
    { name: 'Quality', options: ['Quality A', 'Quality B'], choose: 1, roll: oath.roll, lasts: 'battle' },
  ]
  const whole = { choose: 2, repeat: 'free', lasts: 'battle', parts }
  expect([facts(code.id), facts('imperial-knights.questoris-companions.heroes-of-legend')]).toEqual([
    { choiceSelection: { ...whole, at: [{ moment: 'battle-formations' }] }, choiceOverrides: undefined },
    {
      choiceSelection: undefined,
      choiceOverrides: [
        {
          rule: 'Code Chivalric',
          ruleRecord: `ability:${code.id}`,
          selection: {
            ...whole,
            at: [{ moment: 'battle-formations' }, { moment: 'turn-start', phase: null, turn: 'your-turn' }],
            repeat: 'once-per-battle',
            stacks: true,
          },
        },
      ],
    },
  ])
})

// A transport's `splitsUnit` sits in the same `roster` block as `movement` and `addsUnits` (vs-data#269).
it('keeps a roster block that splits a transported unit, with the movement beside it', () => {
  const fields = { roster: { movement: ['advance-and-charge'], splitsUnit: { selectors: ['KABALITE WARRIORS'], unsplitOnly: true } } }
  expect(effectsOf(fields).roster).toEqual(fields.roster)
})

// A Stratagem's Battle-shock entry may leave out its trigger only where VS Data types the When it then takes (vs-data#337).
it('reads a Battle-shock entry with no trigger only on a Stratagem whose When is typed, its after too', () => {
  const battleShock = { tests: [{ to: 'hit' }], clears: [{ to: 'unit', after: 'shooting' }] }
  const withFields = (id: string, fields: object) => statingRecord(`necrons.test.${id}`, { ...fields, battleShock })
  const stratagem = (when: unknown) => ({ stratagem: { limit: 'phase', when, target: { unresolved: 'Not typed.' } } })
  const { effects } = compacted([
    withFields('typed', stratagem({ at: 'phase', after: 'enemy-shot' })),
    withFields('typed-no-after', stratagem({ at: 'phase-start' })),
    withFields('untyped-after', stratagem({ at: 'phase', after: { unresolved: 'Not typed.' } })),
    withFields('untyped-when', stratagem({ unresolved: 'Not typed.' })),
    withFields('ability', {}),
  ])
  const unresolved = { unresolved: 'Praetorium cannot read this battleShock block' }
  const ids = ['typed', 'typed-no-after', 'untyped-after', 'untyped-when', 'ability']
  expect(ids.map((id) => effects[`ability:necrons.test.${id}`].battleShock)).toEqual([
    battleShock,
    battleShock,
    unresolved,
    unresolved,
    unresolved,
  ])
})

// VS Data types the wargear a choice needs its model to carry (vs-data#331), as Thundercharge needs the Knight Destrier's
// chainsword and spear; compaction names each piece, for the choice's label where no loadout settles it.
it('reads a choice that holds while the model carries some wargear, and names that wargear', () => {
  const wargear = ['imperial-knights.test.chainsword', 'imperial-knights.test.spear']
  const attacks = { role: 'attacker', attacks: ['melee'], characteristic: { name: 'attacks', add: 2 } }
  const combat = {
    readings: [{ choices: [{ conditions: [{ kind: 'carries', wargear }], effects: [attacks] }], default: 0, roles: ['attacker'] }],
    trees: [[{ reading: 0 }]],
    contexts: { 'own.one.known': 0 },
  }
  const thundercharge = statingRecord('imperial-knights.test.thundercharge', { combat })
  const { effects } = compacted([thundercharge], undefined, [
    { kind: 'wargear', id: wargear[0]!, name: 'Bellatus reaper chainsword' },
    { kind: 'wargear', id: wargear[1]!, name: 'Thundershock spear' },
  ])
  const choices = textFactsOfVsData(effects['ability:imperial-knights.test.thundercharge']).combat?.leaves[0]?.compiled?.choices
  expect(choices?.map(({ label, carries }) => ({ label, carries }))).toEqual([
    { label: 'Carries Bellatus reaper chainsword and Thundershock spear', carries: wargear },
  ])
})

// VS Data types moving over every model and terrain (vs-data#372), as the Translocation Shroud does beside its fixed Advance,
// and a Stratagem's Battle-shock test for the unit its When names (vs-data#383), as Grav-inhibitor Field's charging unit.
it('reads moving over every model and terrain, and a Battle-shock test for the unit a typed When names', () => {
  const movement = [
    { kind: 'roll', to: 'unit', roll: 'advance', fixed: 6 },
    { kind: 'move-over', to: 'unit', anyModel: true, anyTerrain: true },
  ]
  const battleShock = { tests: [{ to: 'triggering' }] }
  const withFields = (id: string, fields: object) => statingRecord(`necrons.test.${id}`, fields)
  const stratagem = (when: unknown) => ({ stratagem: { limit: 'phase', when, target: { unresolved: 'Not typed.' } }, battleShock })
  const { effects } = compacted([
    withFields('shroud', { movement }),
    withFields('charge', stratagem({ at: 'phase', after: 'enemy-declared-charge' })),
    withFields('no-after', stratagem({ at: 'phase-start' })),
    withFields('ability', { battleShock }),
  ])
  const unresolved = { unresolved: 'Praetorium cannot read this battleShock block' }
  expect(effects['ability:necrons.test.shroud'].movement).toEqual(movement)
  expect(textFactsOfVsData(effects['ability:necrons.test.shroud']).unreadEffects).toBeUndefined()
  expect(['charge', 'no-after', 'ability'].map((id) => effects[`ability:necrons.test.${id}`].battleShock)).toEqual([
    battleShock,
    unresolved,
    unresolved,
  ])
})

// A Stratagem's destroyed models that fight name no unit but the one its own target types (vs-data#550).
it('keeps a Stratagem’s typed target beside what it does, but no enemy unit it targets', () => {
  const target = { count: 1, entity: 'unit', keywords: ['NECRONS'], side: 'friendly' }
  const extraAttacks = [{ kind: 'after-destroyed', attack: 'fight', to: 'unit', when: 'with-unit', lasts: 'phase' }]
  const stratagem = { limit: 'phase', when: { at: 'phase', after: 'enemy-fought' }, target }
  const withFields = (id: string, fields: object) => statingRecord(`necrons.test.${id}`, { stratagem, ...fields })
  const enemyChanges = [{ units: 'selected', withinInches: 12, after: 'stratagem-used', lasts: 'phase', changes: { move: -2 } }]
  const enemy = { limit: 'phase', when: { at: 'phase', after: 'enemy-set-up' }, target: { ...target, side: 'enemy' } }
  const { effects } = compacted([
    withFields('fights', { extraAttacks, combat: null }),
    withFields('nothing', { combat: null }),
    withFields('slows', { enemyChanges, stratagem: enemy }),
  ])
  expect(['fights', 'nothing', 'slows'].map((id) => effects[`ability:necrons.test.${id}`])).toEqual([
    { extraAttacks, combat: null, stratagemTarget: target, stratagemCombat: { target: 'friendly' } },
    { combat: null },
    { enemyChanges },
  ])
})

it('keeps the typed duration of a Stratagem combat block beside its target side', () => {
  const id = 'core.test-screen'
  const { effects } = compacted([
    statingRecord(id, {
      combat: { unresolved: 'No reading.' },
      detail: { kind: 'core-stratagem', effect: { duration: 'end-of-phase' } },
      stratagem: { target: { side: 'friendly' } },
    }),
  ])
  expect(textFactsOfVsData(effects[`ability:${id}`]).stratagemCombat).toEqual({ duration: 'phase', target: 'friendly' })

  const incomplete = effectsOf({
    combat: {
      readings: [{ choices: [{ conditions: [], effects: [{ role: 'defender', attacks: ['ranged'], invulnerable: 4 }] }], default: 1 }],
      trees: [[{ reading: 0 }]],
      contexts: { 'stratagem-shooting.one.known': 0 },
    },
    combatMetadata: [{ reading: 0, choice: 0, effects: [{ index: 0, lasts: 'phase' }] }],
    stratagem: { target: { side: 'friendly', more: true } },
  })
  expect(textFactsOfVsData(incomplete).stratagemCombat).toEqual({ target: 'friendly', targetIncomplete: true })
})

it('keeps a duration for a defensive Stratagem only when its listed effects agree', () => {
  const defence = { kind: 'incoming-hit-modifier', duration: 'phase' }
  const extension = { kind: 'extend-to-second-unit', effect: { ...defence, duration: 'end-of-phase' } }
  const card = (
    name: string,
    effects: unknown[],
    { target = { side: 'friendly' }, detail = {} }: { target?: object; detail?: object } = {},
  ) =>
    statingRecord(`necrons.test.${name}`, {
      combat: { unresolved: 'No reading.' },
      detail: { ...detail, effects },
      stratagem: { target },
    })
  const { effects } = compacted([
    card('phase', [defence, extension]),
    card('turn', [{ ...defence, duration: 'end-of-turn' }]),
    card('different', [defence, { ...defence, duration: 'turn' }]),
    card('unknown', [defence, { kind: 'move' }]),
    card('extension-conflict', [defence, { ...extension, duration: 'turn' }]),
    card('single-conflict', [defence], { detail: { kind: 'stratagem', effect: { duration: 'end-of-turn' } } }),
    card('target-unknown', [defence], { target: { unresolved: 'No target.' } }),
    card('target-in-detail', [defence], { target: { unresolved: 'No target.' }, detail: { target: { side: 'friendly' } } }),
  ])
  expect(
    ['phase', 'turn', 'different', 'unknown', 'extension-conflict', 'single-conflict', 'target-unknown', 'target-in-detail'].map(
      (name) => textFactsOfVsData(effects[`ability:necrons.test.${name}`]).stratagemCombat,
    ),
  ).toEqual([
    { duration: 'phase', target: 'friendly' },
    { duration: 'turn', target: 'friendly' },
    { target: 'friendly' },
    { target: 'friendly' },
    { target: 'friendly' },
    { target: 'friendly' },
    undefined,
    { duration: 'phase' },
  ])
})

// VS Data facts v1 grew by two optional fields (vs-data#383, vs-data#331), which a reader before them holds back.
it('reads mortal wounds for the unit a typed When names, and wargear a model carries more than one of', () => {
  const combatOf = (conditions: unknown[], effect: Record<string, unknown>) => ({
    readings: [
      { choices: [{ conditions, effects: [{ role: 'attacker', attacks: ['melee'], ...effect }] }], default: 0, roles: ['attacker'] },
    ],
    trees: [[{ reading: 0 }]],
    contexts: { 'own.one.known': 0 },
  })
  const mortalWounds = {
    timing: 'outside-attacks',
    rolls: 1,
    perModel: true,
    to: 'triggering',
    outcomes: [{ min: 6, max: 6, damage: { dice: 0, sides: 6, bonus: 1 } }],
  }
  const blade = 'drukhari.test.blade'
  const withFields = (id: string, fields: object) => statingRecord(`drukhari.test.${id}`, fields)
  const { effects } = compacted(
    [
      withFields('field', {
        stratagem: { limit: 'phase', when: { at: 'phase', after: 'enemy-declared-charge' }, target: { unresolved: 'Not typed.' } },
        combat: combatOf([], { mortalWounds }),
      }),
      withFields('blades', {
        combat: combatOf([{ kind: 'carries', wargear: [blade], count: 2 }], { characteristic: { name: 'attacks', add: 1 } }),
      }),
    ],
    undefined,
    [{ kind: 'wargear', id: blade, name: 'Blade' }],
  )
  // A reader before them holds back each block as `{ unresolved: 'Praetorium cannot read this combat block' }`.
  expect([effects['ability:drukhari.test.field'].combat.unresolved, effects['ability:drukhari.test.blades'].combat.unresolved]).toEqual([
    undefined,
    undefined,
  ])
  expect(effects['ability:drukhari.test.field'].combat.readings[0].choices[0].effects[0].mortalWounds).toEqual(mortalWounds)
  const choices = textFactsOfVsData(effects['ability:drukhari.test.blades']).combat?.leaves[0]?.compiled?.choices
  expect(choices?.map(({ label, carries, carriesCounts }) => ({ label, carries, carriesCounts }))).toEqual([
    { label: 'Carries 2 × Blade', carries: [blade], carriesCounts: { [blade]: 2 } },
  ])
})

// The simulator drops mortal wounds outside the attacks before it reads `to`, so one in the attacks would lose its unit.
it('holds back mortal wounds for the unit a typed When names in the attacks', () => {
  const fields = (timing: string) => ({
    stratagem: { limit: 'phase', when: { at: 'phase', after: 'enemy-declared-charge' }, target: { unresolved: 'Not typed.' } },
    combat: {
      readings: [
        {
          choices: [
            {
              conditions: [],
              effects: [
                {
                  role: 'attacker',
                  attacks: ['melee'],
                  mortalWounds: {
                    timing,
                    rolls: 1,
                    to: 'triggering',
                    outcomes: [{ min: 6, max: 6, damage: { dice: 0, sides: 6, bonus: 1 } }],
                  },
                },
              ],
            },
          ],
          default: 0,
          roles: ['attacker'],
        },
      ],
      trees: [[{ reading: 0 }]],
      contexts: { 'own.one.known': 0 },
    },
  })
  const timings = ['before', 'after']
  const { effects } = compacted(timings.map((timing) => statingRecord(`drukhari.test.${timing}`, fields(timing))))
  expect(timings.map((timing) => effects[`ability:drukhari.test.${timing}`].combat.unresolved)).toEqual(
    timings.map(() => 'Praetorium cannot read this combat block'),
  )
})

// A rule may act in a fight through a field Praetorium does not know, so compaction keeps a marker of it beside the
// blocks it reads, and the simulator never takes such a rule as acting only outside a fight.
it('keeps a field it cannot read as a marker beside the blocks it reads', () => {
  const fields = { roster: { movement: ['advance-and-charge'] }, teleports: { units: ['NECRONS'] }, detail: 'Words.' }
  expect(effectsOf(fields)).toEqual({
    roster: { movement: ['advance-and-charge'] },
    unread: ['teleports'],
  })
})

// The battle reads a CP gain, so compaction keeps it as a block, and the simulator leaves out a rule that only gains CP
// and moves rather than list it as not calculated.
it('reads a CP gain as a block that acts outside a fight', () => {
  const cpGain = { timing: { at: 'phase-start', phase: 'command', turn: 'own' }, condition: 'on-battlefield' }
  const fields = { roster: { movement: ['advance-and-charge'] }, cpGain }
  const blocks = effectsOf(fields)
  expect([blocks, actsOutsideCombat(textFactsOfVsData(blocks))]).toEqual([fields, true])
})

// What a rule changes about Fire Overwatch and Heroic Intervention (vs-data#267) is kept as a block. The simulator leaves out
// a rule that only changes them rather than list it as not calculated: Fire Overwatch itself reads the Hit rolls it gives.
it('reads a coreStratagems block as one that acts outside a fight', () => {
  const coreStratagems = [
    { stratagem: 'fire-overwatch', target: 'unit', cp: { set: 0 }, otherUses: 'ignored', limit: 'turn', armyLimit: true },
    {
      stratagem: 'fire-overwatch',
      target: 'unit',
      hitsOn: 5,
      hitsOnInstead: { hitsOn: 4, conditions: [{ kind: 'stated', label: 'On an objective marker you control' }] },
    },
    {
      stratagem: 'fire-overwatch',
      target: 'unit',
      hitsOn: 3,
      conditions: [{ kind: 'leading' }, { kind: 'for-units', keywords: ['GUARDIANS'] }],
    },
    { stratagem: 'heroic-intervention', target: 'unit', cp: { add: -1 }, otherUses: 'uncounted', perTarget: 'phase', optional: true },
    {
      stratagem: 'heroic-intervention',
      target: 'selected-enemy',
      denied: true,
      withinInches: 6,
      excludedKeywords: ['VEHICLE'],
      more: true,
    },
  ]
  const fields = { coreStratagems }
  const blocks = effectsOf(fields)
  expect([blocks, actsOutsideCombat(textFactsOfVsData(blocks))]).toEqual([fields, true])
  expect(textFactsOfVsData(blocks).overwatchHits).toEqual([
    { hitsOn: 5 },
    { hitsOn: 4, when: 'On an objective marker you control' },
    { hitsOn: 3, led: true, keywords: ['GUARDIANS'] },
  ])
  expect(textFactsOfVsData(blocks).coreStratagemUses).toContainEqual(
    expect.objectContaining({ key: 'core.heroic-intervention', perTarget: 'phase' }),
  )
  const denial = effectsOf({
    coreStratagems: [{ stratagem: 'fire-overwatch', target: 'selected-enemy', denied: true }],
    stratagem: { target: { side: 'friendly', keywords: ['TEST KEYWORD'] } },
  })
  expect(textFactsOfVsData(denial).stratagemTarget?.allowed).toEqual([['test keyword']])
  const friendly = {
    target: 'friendly',
    withinInches: 12,
    recipientKeywords: ['BATTLELINE'],
    excludedKeywords: ['VEHICLE'],
    cp: { add: -1 },
    limit: 'battle-round',
    armyLimit: true,
    sharedLimit: true,
  }
  const shared = ['fire-overwatch', 'heroic-intervention'].map((stratagem) => ({ stratagem, ...friendly }))
  const mixed = effectsOf({ coreStratagems: [...coreStratagems, { stratagem: 'future-stratagem' }, ...shared] })
  expect(mixed).toEqual({ coreStratagems, extendedCoreStratagems: shared, unread: ['coreStratagems'] })
  const facts = textFactsOfVsData(mixed)
  expect(facts.unreadEffects).toBe(true)
  expect(facts.coreStratagemUses?.filter(({ sharedLimit }) => sharedLimit)).toMatchObject(
    shared.map(({ stratagem }) => ({
      key: `core.${stratagem}`,
      cp: { add: -1 },
      armyLimit: true,
      sharedLimit: true,
      friendly: { withinInches: 12, recipientKeywords: ['BATTLELINE'], excludedKeywords: ['VEHICLE'] },
    })),
  )
})

// Destroyed models a rule brings back (vs-data#268) return after the phase's attacks or in another phase, so compaction
// keeps them as a block and the simulator leaves out a rule that only brings them back rather than list it as not calculated.
it('reads a restores block as one that acts outside a fight', () => {
  const restores = {
    entries: [
      {
        kind: 'return',
        when: { phase: 'command', turn: 'own', start: true },
        to: 'unit',
        models: { dice: 1, sides: 3, bonus: 0 },
        upTo: true,
        excludedModelKeywords: ['CHARACTER'],
        conditions: [{ kind: 'below-starting-strength' }],
      },
      {
        kind: 'return',
        when: { phase: 'command', turn: 'own' },
        to: 'led-unit',
        models: 1,
        bodyguard: true,
        roll: { min: 2 },
        instead: [{ conditions: [{ kind: 'stated', label: 'Rolled a 6' }], models: 2, upTo: true }],
      },
      { kind: 'return', after: 'kill', to: 'friendly', select: 'one', withinInches: 12, recipientKeywords: ['TROOPS'], all: true },
      { kind: 'revive', destroyed: true, to: 'self', roll: { min: 2 }, wounds: 'full', limit: 'once-per-battle' },
    ],
  }
  const fields = { restores }
  const blocks = effectsOf(fields)
  expect([blocks, actsOutsideCombat(textFactsOfVsData(blocks))]).toEqual([fields, true])
})

// The Army Faction a rule holds under and the Faction keyword it gives are stated only in `detail`, which compaction
// otherwise drops; a datasheet's copy of the rule and an allied unit's army rules read them.
it('keeps the Army Faction and the Faction keyword a record’s detail states beside its blocks', () => {
  const ofDetail = (id: string, detail: unknown) => statingRecord(`necrons.test.${id}`, { combat: null, detail })
  const { effects } = compacted([
    ofDetail('own', { armyFaction: 'NECRONS', kind: 'aura' }),
    ofDetail('conditioned', { condition: { armyFaction: 'NECRONS' } }),
    ofDetail('replaced', { replace: { CRYPTEK: 'NECRONS', LYCHGUARD: 'NECRONS' }, replacementFactionKeyword: 'NECRONS' }),
    ofDetail('worded', 'Words.'),
  ])
  expect([
    effects['ability:necrons.test.own'],
    effects['ability:necrons.test.conditioned'],
    effects['ability:necrons.test.replaced'],
    effects['ability:necrons.test.worded'],
  ]).toEqual([
    { combat: null, armyFaction: 'NECRONS' },
    { combat: null, armyFaction: 'NECRONS' },
    { combat: null, factionReplacement: { units: ['CRYPTEK', 'LYCHGUARD'], keyword: 'NECRONS' } },
    { combat: null },
  ])
})

// Each Conversion variant states its distance and roll only in `detail`; the simulator reads them off the record a weapon's keyword names.
it('keeps the distance and roll a Conversion variant’s detail states', () => {
  const detail = {
    kind: 'weapon-keyword',
    effect: 'critical-hit',
    condition: { distanceInches: 18, operator: 'more-than', measuredFrom: 'bearer', to: 'target unit' },
    trigger: { roll: 'hit', unmodifiedAtLeast: 4, threshold: '4+', successfulRequired: true },
  }
  const { effects } = compacted([statingRecord('necrons.test.conversion-18', { combat: null, detail })])
  const conversion = { beyondInches: 18, criticalHit: 4, successfulRequired: true }
  expect([
    effects['ability:necrons.test.conversion-18']?.conversion,
    textFactsOfVsData(effects['ability:necrons.test.conversion-18']).conversion,
  ]).toEqual([conversion, conversion])
})

describe('an attachment block that gives a role', () => {
  // Attachment legality places a role only on a list of units alone, so any other role must stop the release.
  const attachmentOf = (attachment: Record<string, unknown>) => effectsOf({ attachment }).attachment

  it('stops the release for a role beside anything but its units, or one VS Data does not name', () => {
    for (const attachment of [
      { units: ['DESTROYERS'], role: 'supports', substitutes: ['TACTICAL SQUAD'] },
      { units: ['DESTROYERS'], role: 'supports', requiresLeader: true },
      { units: ['DESTROYERS'], role: 'support' },
    ])
      expect(() => attachmentOf(attachment)).toThrow(/ability:necrons\.test\.phase-shift.*role/)
  })

  it('keeps a role beside only its units', () => {
    expect(attachmentOf({ units: ['DESTROYERS'], role: 'supports' })).toEqual({ units: ['DESTROYERS'], role: 'supports' })
  })

  it('still holds back an attachment block it cannot read that gives no role', () => {
    expect(attachmentOf({ units: ['DESTROYERS'], during: 'the battle' })).toEqual({
      unresolved: 'Praetorium cannot read this attachment block',
    })
  })
})

it('keeps each Enhancement’s eligibility from its rule facts, under its Detachment, with the roster definitions', () => {
  const eligibility = { basis: 'app-eligibility-rows', anyOf: [{ keywords: ['CAPTAIN'] }] }
  const construction = constructionOf([
    {
      kind: 'ability',
      id: 'necrons.test.relic',
      aliases: [],
      name: 'Relic',
      summary: 'Bearer may reroll.',
      data: {
        ruleType: 'enhancement',
        detachment: { kind: 'detachment', id: 'necrons.test' },
        facts: { format: 'vs-data-facts', version: '1', fields: { enhancement: { type: 'model', points: 10, eligibility } } },
      },
    },
    // The roster definition alone says the Detachment gives it on its own, as Pantheon of Woe gives a C'tan its Enhancement.
    {
      kind: 'enhancement',
      id: 'necrons.test.relic',
      name: 'Relic',
      aliases: [],
      category: 'rosters',
      data: { formatVersion: 2, detachment: 'necrons.test', automatic: true, eligibility },
    },
  ])
  expect(construction.definitions.enhancement).toEqual({
    'necrons.test.relic': { name: 'Relic', data: { type: 'model', points: 10, eligibility, automatic: true, detachment: 'necrons.test' } },
  })
})

it('gives a piece of wargear each unit ability whose identity entry references it', () => {
  const shield = {
    kind: 'wargear',
    id: 'necrons.test.shield',
    name: 'Shield',
    aliases: [],
    category: 'rosters',
    data: { formatVersion: 2 },
  }
  const ward = { kind: 'ability', id: 'necrons.test.ward', name: 'Ward', references: [{ kind: 'wargear', id: 'necrons.test.shield' }] }
  const construction = constructionOf([shield], 'MFM 1.6', [ward])
  expect(construction.definitions.wargear?.['necrons.test.shield']?.data.rules).toEqual(['necrons.test.ward'])
})

it('keeps the rules a piece of wargear’s own record names beside the abilities that name it', () => {
  const data = { formatVersion: 2, rules: ['necrons.test.gift'] }
  const shield = { kind: 'wargear', id: 'necrons.test.shield', name: 'Shield', aliases: [], category: 'rosters', data }
  const ward = { kind: 'ability', id: 'necrons.test.ward', name: 'Ward', references: [{ kind: 'wargear', id: 'necrons.test.shield' }] }
  const construction = constructionOf([shield], 'MFM 1.6', [ward])
  expect(construction.definitions.wargear?.['necrons.test.shield']?.data.rules).toEqual(['necrons.test.gift', 'necrons.test.ward'])
})

it('gives a unit the unit abilities whose identity entries reference it', () => {
  const blades = { kind: 'unit', id: 'necrons.blades', name: 'Blades', aliases: [], category: 'rosters', data: { faction: 'necrons' } }
  const evasion = { kind: 'ability', id: 'necrons.blades.evasion', name: 'Evasion', aliases: [], data: { ruleType: 'unit-ability' } }
  const linked = { kind: 'ability', id: 'necrons.blades.evasion', name: 'Evasion', references: [{ kind: 'unit', id: 'necrons.blades' }] }
  const construction = constructionOf([blades, evasion], 'MFM 1.6', [linked])
  expect(construction.definitions.unit?.['necrons.blades']?.data.abilities).toEqual(['necrons.blades.evasion'])
})

it('leaves a provisional unit ability out of the unit’s own, as VS Data does not say whether it is a choice', () => {
  const blades = { kind: 'unit', id: 'necrons.blades', name: 'Blades', aliases: [], category: 'rosters', data: { faction: 'necrons' } }
  const copied = {
    kind: 'ability',
    id: 'necrons.blades.copied',
    name: 'Copied',
    aliases: [],
    data: { ruleType: 'unit-ability', provisional: true },
  }
  const linked = { kind: 'ability', id: 'necrons.blades.copied', name: 'Copied', references: [{ kind: 'unit', id: 'necrons.blades' }] }
  const construction = constructionOf([blades, copied], 'MFM 1.6', [linked])
  expect(construction.definitions.unit?.['necrons.blades']?.data.abilities).toBeUndefined()
})

it('gives no unit an ability its rules version marks absent, as the Captain on Bike lacks the Relic Shield', () => {
  const captain = {
    kind: 'unit',
    id: 'sm.captain-on-bike',
    name: 'Captain on Bike',
    aliases: [],
    category: 'rosters',
    data: { faction: 'sm' },
  }
  const shield = {
    kind: 'ability',
    id: 'sm.captain-on-bike.relic-shield',
    name: 'Relic Shield',
    absent: true as const,
    references: [{ kind: 'unit', id: 'sm.captain-on-bike' }],
  }
  const construction = constructionOf([captain], 'MFM 1.6', [shield])
  expect(construction.definitions.unit?.['sm.captain-on-bike']?.data.abilities).toBeUndefined()
})

it('gives a Detachment each detachment rule naming it', () => {
  const pantheon = {
    kind: 'detachment',
    id: 'necrons.pantheon',
    name: 'Pantheon',
    aliases: [],
    category: 'rosters',
    data: { faction: 'necrons' },
  }
  const data = { ruleType: 'detachment-rule', detachment: { kind: 'detachment', id: 'necrons.pantheon' } }
  const construction = constructionOf([pantheon, { kind: 'ability', id: 'necrons.pantheon.woe', name: 'Woe', aliases: [], data }])
  expect(construction.definitions.detachment?.['necrons.pantheon']?.data.rules).toEqual(['necrons.pantheon.woe'])
})

// VS Data files an army rule under its faction's id, as `necrons.reanimation-protocols`; its faction lists it, as a
// Detachment lists its rules, so the rules reference reads a faction's army rules by VS Data id.
it('gives a faction each army rule filed under its id', () => {
  const necrons = { kind: 'faction', id: 'necrons', name: 'Necrons', aliases: [], category: 'rosters', data: {} }
  const armyRule = (id: string) => ({ kind: 'ability', id, name: id, aliases: [], data: { ruleType: 'army-rule' } })
  const construction = constructionOf([necrons, armyRule('necrons.reanimation-protocols'), armyRule('necrons.command-protocols')])
  expect(construction.definitions.faction?.['necrons']?.data.armyRules).toEqual([
    'necrons.command-protocols',
    'necrons.reanimation-protocols',
  ])
})

// A faction's army rules aren't all printed on each of its datasheets, so a unit holds only those whose entries name it.
it('gives a unit the army rules whose identity entries reference it, and none of its faction’s others', () => {
  const blades = { kind: 'unit', id: 'necrons.blades', name: 'Blades', aliases: [], category: 'rosters', data: { faction: 'necrons' } }
  const armyRule = (id: string) => ({ kind: 'ability', id, name: id, aliases: [], data: { ruleType: 'army-rule' } })
  const linked = {
    kind: 'ability',
    id: 'necrons.reanimation-protocols',
    name: 'Reanimation Protocols',
    references: [{ kind: 'unit', id: 'necrons.blades' }],
  }
  const construction = constructionOf(
    [blades, armyRule('necrons.reanimation-protocols'), armyRule('necrons.command-protocols')],
    'MFM 1.6',
    [linked],
  )
  const unit = construction.definitions.unit?.['necrons.blades']?.data
  expect([unit?.armyRules, unit?.abilities]).toEqual([['necrons.reanimation-protocols'], undefined])
})

it('gives a Crucible unit the provisional abilities that reference it and name no wargear, and no other unit any', () => {
  const unit = (id: string, data = {}) => ({
    kind: 'unit',
    id,
    name: id,
    aliases: [],
    category: 'rosters',
    data: { faction: 'necrons', ...data },
  })
  const provisional = (id: string) => ({
    kind: 'ability',
    id,
    name: id,
    aliases: [],
    data: { ruleType: 'unit-ability', provisional: true },
  })
  const referencing = (id: string, ...references: { kind: string; id: string }[]) => ({ kind: 'ability', id, name: id, references })
  const construction = constructionOf(
    [
      unit('necrons.champion', { crucible: true }),
      unit('necrons.blades'),
      provisional('necrons.champion.duel'),
      provisional('necrons.champion.blade-rite'),
      provisional('necrons.blades.duel'),
    ],
    'MFM 1.6',
    [
      referencing('necrons.champion.duel', { kind: 'unit', id: 'necrons.champion' }),
      // One tied to wargear may be a choice VS Data does not state yet.
      referencing(
        'necrons.champion.blade-rite',
        { kind: 'unit', id: 'necrons.champion' },
        { kind: 'wargear', id: 'necrons.champion.blade' },
      ),
      referencing('necrons.blades.duel', { kind: 'unit', id: 'necrons.blades' }),
    ],
  )
  const units = construction.definitions.unit
  expect([units?.['necrons.champion']?.data.abilities, units?.['necrons.blades']?.data.abilities]).toEqual([
    ['necrons.champion.duel'],
    undefined,
  ])
})

it('keeps each Combat Patrol whole, under its Detachment’s ID', () => {
  const id = 'necrons.test-guard'
  const data = {
    units: [
      {
        id: `${id}.overlord`,
        name: 'Overlord',
        warlord: true,
        models: [{ name: 'Overlord', count: 1, wargear: [{ name: 'Blade', count: 1 }] }],
      },
    ],
    enhancements: [{ name: 'Relic', default: true }, { name: 'Ward' }],
    stratagems: ['Advance'],
  }
  const patrol = { kind: 'combat-patrol', id, name: 'Test Guard', aliases: [], category: 'combat-patrols', data }
  const detachment = { kind: 'detachment', id, name: 'Test Guard', aliases: [], category: 'rosters', data: { faction: 'necrons' } }
  const construction = constructionOf([detachment, patrol])
  const definitions = vsDataDefinitions(construction)
  expect(definitions.get('combat-patrol', id)).toEqual({ id, name: 'Test Guard', data })
})

it('gives a Combat Patrol’s rules their names, types and Stratagem timing, and keeps their words apart from its army’s', () => {
  const id = 'necrons.test-guard'
  const rule = (name: string, data: Record<string, unknown>) => ({
    kind: 'patrol-rule',
    id: `${id}.${name.toLowerCase()}`,
    name,
    aliases: [],
    category: 'combat-patrols',
    data: { group: 'Test Guard', summary: `What ${name} does.`, ...data },
  })
  const shared = {
    kind: 'ability',
    id: 'necrons.protocols',
    name: 'Protocols',
    aliases: [],
    data: { ruleType: 'army-rule', summary: 'Shared.' },
  }
  const ref = (kind: string, name: string) => ({ kind, id: name })
  const patrol = {
    kind: 'combat-patrol',
    id,
    name: 'Test Guard',
    aliases: [],
    category: 'combat-patrols',
    data: {
      units: [{ id: `${id}.lord`, name: 'Lord', warlord: true, models: [], abilities: [ref('patrol-rule', `${id}.stride`)] }],
      enhancements: [],
      stratagems: ['Advance'],
      rules: [ref('ability', shared.id), ref('patrol-rule', `${id}.ward`), ref('patrol-rule', `${id}.advance`)],
    },
  }
  const detachment = { kind: 'detachment', id, name: 'Test Guard', aliases: [], category: 'rosters', data: { faction: 'necrons' } }
  const advance = rule('Advance', {
    ruleType: 'stratagem',
    cp: 1,
    detachment: { kind: 'detachment', id },
    stratagem: { phases: ['movement'], turn: 'own' },
  })
  // One VS Data holds back keeps its name, and stops no release.
  const ward = rule('Ward', { ruleType: 'enhancement', summary: { unresolved: 'Repeated the official wording.' } })
  rebuild([detachment, patrol, shared, rule('Stride', { ruleType: 'unit-ability' }), ward, advance])
  expect(vsDataDefinitions(constructionSnapshot()).get('combat-patrol', id)?.data).toMatchObject({
    units: [{ abilities: [{ kind: 'patrol-rule', id: `${id}.stride`, name: 'Stride', ruleType: 'unit-ability' }] }],
    rules: [
      { kind: 'ability', id: shared.id, name: 'Protocols', ruleType: 'army-rule' },
      { kind: 'patrol-rule', id: `${id}.ward`, name: 'Ward', ruleType: 'enhancement' },
      { kind: 'patrol-rule', id: `${id}.advance`, name: 'Advance', stratagem: { cp: 1, phases: ['movement'], turn: 'own' } },
    ],
  })
  const compact = vsDataSummariesSchema.parse(snapshot())
  expect(compact.records.filter(({ kind }) => kind === 'patrol-rule').map(({ summary }) => summary)).toEqual([
    'What Advance does.',
    'What Stride does.',
  ])
  // The Stratagems any army's Detachment is offered from.
  expect(compact.stratagems).toEqual([])
})

// The prices revision hashes this file, so an empty kind would reprice every stored list for nothing.
it('writes no Combat Patrol kind for a release without one', () => {
  expect(constructionSnapshot().definitions).not.toHaveProperty('combat-patrol')
})

it('names the units the identity marks absent from the rules version as unavailable', () => {
  const construction = constructionOf([record], 'MFM 1.6', [{ kind: 'unit', id: 'necrons.dropped', name: 'Dropped', absent: true }])
  expect(construction.unavailable).toEqual(['necrons.dropped'])
})

it('keeps each weapon profile under its unit, named for its mode, with the values VS Data prints', () => {
  const data = {
    unit: 'necrons.warriors',
    wargear: 'necrons.warriors.gauss-flayer',
    range: 24,
    attacks: 1,
    skill: 4,
    strength: 4,
    armourPenetration: 0,
    damage: 1,
  }
  const construction = constructionOf([
    { kind: 'weapon-profile', id: 'necrons.warriors.standard', name: 'Standard', aliases: [], category: 'profiles', data },
  ])
  const definitions = vsDataDefinitions(construction)
  expect(definitions.weaponProfilesOf('necrons.warriors')).toEqual([{ id: 'necrons.warriors.standard', name: 'Standard', data }])
})

it('reads a retired unit as the one unit it is replaced by', () => {
  const retired = { kind: 'unit', id: 'necrons.old', name: 'Old', retired: { replacedBy: ['necrons.new'] } }
  const construction = constructionOf([record], 'MFM 1.6', [retired])
  expect(construction.replacements).toEqual({ 'necrons.old': 'necrons.new' })
})

it('keeps the release’s terrain records', () => {
  const deployment = {
    formatVersion: 1,
    kind: 'deployment-map',
    id: 'deployment-test-arena',
    name: 'Test arena',
    provenance: { basis: 'synthetic', note: 'Invented.' },
    board: { width: 36, height: 36 },
    zones: [],
    territories: [],
    objectives: [{ id: 'centre', at: { x: 18, y: 18 } }],
  }
  const compact = compacted([record, { kind: 'deployment-map', id: deployment.id, aliases: [], category: 'terrain', data: deployment }])
  expect(compact.terrain.map(({ id }: { id: string }) => id)).toEqual([deployment.id])
})

it('keeps the actions a mission pack says when each can start, leaving out one it cannot read', () => {
  const action = { id: 'test-pack.cleanse', name: 'Cleanse', card: 'test-pack.cleanse', starts: { phase: 'shooting', turn: 'own' } }
  const unreadable = { ...action, id: 'test-pack.unknown', starts: { phase: 'deployment', turn: 'own' } }
  const pack = {
    kind: 'mission-pack',
    id: 'test-pack',
    aliases: [],
    category: 'mission-packs',
    data: { ...missionPack(), actions: [action, unreadable] },
  }
  const compact = compacted([record, pack])
  expect(compact.missionPacks[0].actions).toEqual([{ ...action, aliases: [] }])
})

// Combat Patrol picks each primary by Detachment, and every pack states its battles' length and bonus (#2351).
it('keeps a pack’s battle rounds, battle ready bonus and each primary’s Detachment, refusing numbers battles do not play', () => {
  const packWith = (parts: Record<string, unknown>) => {
    const pack = { kind: 'mission-pack', id: 'test-pack', aliases: [], category: 'mission-packs', data: { ...missionPack(), ...parts } }
    const compact = compacted([record, pack])
    return compact.missionPacks[0]
  }
  const primary = { id: 'test-pack.strike', name: 'Strike', aliases: [], detachment: 'necrons.awakened-dynasty', pairings: [], awards: [] }
  const kept = packWith({ battleRounds: { count: 5 }, battleReady: { vp: 10 }, primaries: [primary] })
  expect([kept.battleRounds, kept.battleReady, kept.primaries[0].detachment]).toEqual([
    { count: 5 },
    { vp: 10 },
    'necrons.awakened-dynasty',
  ])
  expect(() => packWith({ battleRounds: { count: 4 } })).toThrow('lasts 4 battle rounds')
  expect(() => packWith({ battleReady: { vp: 5 } })).toThrow('pays 5 VP battle ready')
})

it('compacts core rules that print the CP, Fixed Missions, New Orders, tactical hand and reserves battles play, or none, refusing others', () => {
  const ruled = (id: string, fields?: Record<string, unknown>, version = '1') => {
    const facts = fields && { facts: { format: 'vs-data-facts', version, fields } }
    return compacted([record, { kind: 'core-rule', id, aliases: [], summary: 'A core rule.', data: facts }]).effects[`core-rule:${id}`]
  }
  const swap = { cp: 1, perBattle: 1, phase: 'command', at: 'phase-end', discard: 1, draw: 1 }
  const tactical = 'chapter-approved.tactical-secondary-missions'
  for (const [id, fields] of [
    ['gain-core-cp', undefined],
    ['gain-core-cp', { coreCp: { cp: 1 } }],
    ['chapter-approved.select-secondary-missions', { secondaryChoice: { fixed: 2 } }],
    [tactical, { tacticalSwap: swap }],
    ['deploy-armies', { coreCp: { cp: 2 } }],
  ] as const)
    expect(() => ruled(id, fields)).not.toThrow()
  expect(() => ruled('gain-core-cp', { coreCp: { cp: 2 } })).toThrow('gains 2 CP a Command phase; battles gain 1')
  expect(() => ruled('chapter-approved.select-secondary-missions', { secondaryChoice: { fixed: 3 } })).toThrow('picks 3 Fixed Missions')
  expect(() => ruled(tactical, { tacticalSwap: { ...swap, cp: 2 } })).toThrow('swaps a tactical mission for 2 CP')
  expect(() => ruled(tactical, { tacticalSwap: { ...swap, perBattle: 2 } })).toThrow('1 CP, twice a battle,')
  expect(() => ruled(tactical, { tacticalSwap: { ...swap, phase: 'movement' } })).toThrow('in the movement phase')
  expect(() => ruled(tactical, { tacticalSwap: { ...swap, discard: 2 } })).toThrow('discarding 2 and drawing 1')
  expect(() => ruled(tactical, { tacticalSwap: { ...swap, draw: 2 } })).toThrow('discarding 1 and drawing 2')
  expect(() => ruled('gain-core-cp', { coreCp: { cp: '1' } })).toThrow('gives a coreCp this build cannot read')
  expect(() => ruled('gain-core-cp', { coreCp: { cp: 1 } }, '2')).toThrow('gives vs-data-facts this build cannot read')
  const reserves = 'placing-units-in-strategic-reserves'
  const arriving = 'arriving-from-strategic-reserves'
  const share = (percentOfBattleSizeLimit: unknown) => ({ detail: { pointsCap: { percentOfBattleSizeLimit } } })
  const rounds = (earliestBattleRound: number, battleRound: number) => ({
    detail: { arrival: { earliestBattleRound }, lateDestruction: { battleRound } },
  })
  const hand = (draw: number) => ({ tacticalSwap: swap, detail: { commandStart: { draw } } })
  for (const [id, fields] of [
    [reserves, share(50)],
    [reserves, { detail: { optional: true } }],
    [arriving, rounds(2, 3)],
    [tactical, hand(2)],
  ] as const)
    expect(() => ruled(id, fields)).not.toThrow()
  expect(() => ruled(reserves, share(60))).toThrow('gives detail.pointsCap.percentOfBattleSizeLimit 60; battles play 50')
  expect(() => ruled(reserves, share('half'))).toThrow('gives a detail.pointsCap.percentOfBattleSizeLimit this build cannot read')
  expect(() => ruled(arriving, rounds(1, 3))).toThrow('gives detail.arrival.earliestBattleRound 1; battles play 2')
  expect(() => ruled(arriving, rounds(2, 4))).toThrow('gives detail.lateDestruction.battleRound 4; battles play 3')
  expect(() => ruled(tactical, hand(3))).toThrow('gives detail.commandStart.draw 3; battles play 2')
  const draw = { draw: 2, phase: 'command', at: 'phase-start' }
  expect(ruled(tactical, { ...hand(3), tacticalDraw: draw })).toBeUndefined()
  expect(() => ruled(tactical, { ...hand(2), tacticalDraw: { ...draw, draw: 3 } })).toThrow('gives tacticalDraw.draw 3; battles play 2')
  expect(() => ruled('event-companion.tactical-missions.doubles', { tacticalDraw: { ...draw, draw: 3 } })).toThrow(
    'gives tacticalDraw.draw 3; battles play 2',
  )
  expect(ruled(reserves, { ...share(60), reservesLimit: { percent: 50 } })).toBeUndefined()
  for (const keyword of ['FORTIFICATION', 'FORTIFICATIONS']) {
    const exclusions = { detail: { select: { excludeKeywords: [keyword, 'TEST KEYWORD'] } } }
    expect(textFactsOfVsData(ruled(reserves, exclusions)).startingReserveExclusions).toEqual(['FORTIFICATION', 'TEST KEYWORD'])
    expect(ruled('deploy-armies', exclusions)).toBeUndefined()
  }
  expect(() => ruled(reserves, { ...share(50), reservesLimit: { percent: 60 } })).toThrow('gives reservesLimit.percent 60; battles play 50')
  expect(ruled(arriving, { ...rounds(1, 4), reservesArrival: { fromRound: 2, destroyedAfterRound: 3 } })).toBeUndefined()
  expect(() => ruled(arriving, { ...rounds(2, 3), reservesArrival: { fromRound: 1, destroyedAfterRound: 3 } })).toThrow(
    'gives reservesArrival.fromRound 1; battles play 2',
  )
  expect(() => ruled(arriving, { ...rounds(2, 3), reservesArrival: { fromRound: 2, destroyedAfterRound: 4 } })).toThrow(
    'gives reservesArrival.destroyedAfterRound 4; battles play 3',
  )
  expect(() => ruled(arriving, { ...rounds(2, 3), reservesArrival: { fromRound: 2 } })).toThrow(
    'gives a reservesArrival this build cannot read',
  )
})

it('refuses release values that differ from the combat engine or the extra CP cap', () => {
  const check = (id: string, detail: object) => compacted([{ ...statingRecord(id, { detail }), kind: 'core-rule' }])
  const natural = (roll: number, result: string) => ({ if: { unmodifiedRoll: roll }, result })
  const wound = (atLeast: number, minInclusive = 2) => ({
    requiredResult: [{ atLeast, strengthToToughnessRatio: { minInclusive } }],
    rows: [natural(1, 'fail'), natural(6, 'critical-wound')],
  })
  const modifiers = (maxNetModifier: number, apWorst = 0) => ({
    diceRolls: { hitAndWound: { maxNetModifier } },
    bounds: { 'AP-worst': apWorst },
  })
  const blast = (rounding: string, addDice = 1) => ({ perFive: { base: { addDice } }, rounding })
  const indirect = (upTo: number, hitRerollsAllowed = false) => ({
    whileShooting: { unmodifiedHitRollFailureWithStationaryObserver: { upTo }, hitRerollsAllowed },
  })

  for (const [id, played, changed, field] of [
    ['hit-rolls', { rows: [natural(1, 'fail')] }, { rows: [natural(2, 'fail')] }, 'rows.0.if.unmodifiedRoll'],
    ['wound-rolls', wound(2), wound(3), 'requiredResult.0.atLeast'],
    ['wound-rolls', wound(2), wound(2, 3), 'requiredResult.0.strengthToToughnessRatio.minInclusive'],
    ['wound-rolls', wound(2), { ...wound(2), rows: [natural(1, 'fail'), natural(5, 'critical-wound')] }, 'rows.1.if.unmodifiedRoll'],
    ['profiles.modifiers', modifiers(1), modifiers(2), 'diceRolls.hitAndWound.maxNetModifier'],
    ['profiles.modifiers', modifiers(1), modifiers(1, 1), 'bounds.AP-worst'],
    ['blast', blast('down'), blast('down', 2), 'perFive.base.addDice'],
    ['blast', blast('down'), blast('up'), 'rounding'],
    ['cleave', { effect: { perModels: 5, rounding: 'down' } }, { effect: { perModels: 6, rounding: 'down' } }, 'effect.perModels'],
    ['indirect-shooting', indirect(3), indirect(2), 'whileShooting.unmodifiedHitRollFailureWithStationaryObserver.upTo'],
    ['indirect-shooting', indirect(3), indirect(3, true), 'whileShooting.hitRerollsAllowed'],
    ['plunging-fire', { effect: { improveBy: 1 } }, { effect: { improveBy: 2 } }, 'effect.improveBy'],
    ['event-companion.generating-command-points', { extraCPCap: 1 }, { extraCPCap: 2 }, 'extraCPCap'],
    [
      'event-companion.gain-core-cp-08-02',
      { maxExtraCpPerBattleRoundPerForce: 1 },
      { maxExtraCpPerBattleRoundPerForce: 2 },
      'maxExtraCpPerBattleRoundPerForce',
    ],
  ] as const) {
    expect(() => check(id, played)).not.toThrow()
    expect(() => check(id, changed)).toThrow(`${id} gives detail.${field}`)
  }
  expect(() => check('wound-rolls', {})).not.toThrow()
  expect(() => check('wound-rolls', { requiredResult: [{ strengthToToughnessRatio: {} }] })).not.toThrow()
  expect(() => check('wound-rolls', { requiredResult: [{ strengthToToughnessRatio: { minExclusive: 2 } }] })).toThrow(
    'gives a detail.requiredResult this build cannot read',
  )
  expect(() => check('blast', { perTen: blast('down').perFive, rounding: 'down' })).toThrow('gives a detail.perFive this build cannot read')
  expect(() => check('wound-rolls', { requiredResult: [{ atLeast: '2+' }] })).toThrow(
    'gives a detail.requiredResult.0.atLeast this build cannot read',
  )
})

it('joins the separate objective setup to its pack and layout when compacting a release', () => {
  const layouts = ['test-layout-a', 'test-layout-b'].map((id, index) => ({
    id,
    name: id,
    deployments: [],
    aliases: [],
    ...(index === 0 ? { variant: 1 } : {}),
  }))
  const markers = {
    'test-home': { type: 'home', player: 'attacker' },
    'test-expansion': { type: 'expansion', player: 'defender' },
    'test-central': { type: 'central' },
  }
  const first = { home: ['attacker'], expansion: ['defender'], central: 1, markers, page: '4' }
  const pack = {
    kind: 'mission-pack',
    id: 'test-pack',
    aliases: [],
    category: 'mission-packs',
    data: missionPack({ layouts }),
  }
  const setup = {
    kind: 'mission-objective-setup',
    id: 'test-pack',
    aliases: [],
    category: 'mission-objectives',
    data: { layouts: { 'test-layout-a': first, 'test-layout-b': { ...first, page: 5 } } },
  }
  const compact = compacted([record, pack, setup])
  expect(compact.missionPacks[0].hasObjectiveSetups).toBe(true)
  expect(compact.missionPacks[0].layouts[0].variant).toBe(1)
  expect(compact.missionPacks[0].layouts.map((layout: { objectiveSetup?: unknown }) => layout.objectiveSetup)).toEqual([
    { home: first.home, expansion: first.expansion, central: 1, markers, source: { title: 'An app build', page: '4' } },
    undefined,
  ])
})

it('keeps the ID of an ability that represents a rule part in the compact release', () => {
  const partOf = 'example.whole'
  const part = {
    ...record,
    id: 'example.part',
    data: { facts: { format: 'vs-data-facts', version: '1', fields: { partOf } } },
  }
  const whole = { ...record, id: partOf }
  expect(compacted([part, whole]).effects['ability:example.part']).toEqual({ partOf })
})

it('names a model’s wargear by its own record where another kind of record shares its ID', () => {
  const unit = 'chaos-daemons.pink-horrors'
  const flames = `${unit}.coruscating-pink-flames`
  const compact = compacted([
    roster('unit', unit, { sizes: [10] }),
    roster('model', `${unit}.pink-horror`, { unit, min: 10, max: 10, wargear: { [flames]: 1 } }, 'Pink Horror'),
    roster('wargear', flames, {}, 'Coruscating pink flames'),
    // An ability whose ID is the wargear's, spelled otherwise, listed after it.
    { ...record, id: flames, name: 'Coruscating Pink Flames' },
  ])
  expect(compact.units[unit].models[0].wargear).toEqual([['Coruscating pink flames', 1]])
})
