import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { bsdataRecordsIn } from './bsdataRecords'
import { missionPack, vsDataReleaseFiles, writeFiles } from './vsData.fixtures'
import { checkVsDataRelease, compactVsDataRelease, retiredVsDataLine, vsDataReleaseErrors, writeVsDataConstruction } from './vsDataRelease'
import { vsDataConstructionSchema, vsDataDefinitions } from '../core/vsDataConstruction'
import { vsDataRecordOfBsdata, vsDataSummariesSchema, vsDataUnitSchema } from '../shared/vsData'
import { actsOutsideCombat, textFactsOfVsData, vsDataEffectsPath } from '../shared/vsDataEffects'
import type { RuleSummaryBlock } from '../contracts/rules'
import { optionsWithSharedLimits, unitOption } from '../shared/vsDataUnitLines'

const record = { kind: 'ability', id: 'necrons.test.phase-shift', aliases: [], summary: 'Move one unit.' }
let directory: string

beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'vs-data-release-'))
  writeFiles(directory, vsDataReleaseFiles([record]))
})
afterEach(() => fs.rmSync(directory, { recursive: true, force: true }))

it('accepts a release holding exactly what its manifest lists', () => {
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
  fs.rmSync(directory, { recursive: true })
  writeFiles(directory, vsDataReleaseFiles([record], 'MFM 1.5'))
  expect(() => checkVsDataRelease(directory, [{ id: 'mfm-1-6', name: 'MFM 1.6' }])).toThrow(
    'describes 11th MFM 1.5, which no rules version plays',
  )
})

// An earlier pinned release keeps only its construction file, under the line its tag names, so saved picks holding its VS
// IDs still build: a wrong line would file it beside the playing version's, or drop it.
it('names the retired line an earlier release’s tag gives, and none for a release a rules version plays', () => {
  fs.rmSync(directory, { recursive: true })
  writeFiles(directory, vsDataReleaseFiles([record], 'MFM 1.5'))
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
  fs.rmSync(directory, { recursive: true })
  writeFiles(
    directory,
    vsDataReleaseFiles([
      { ...record, attribution: credit },
      { ...record, id: 'necrons.test.other', attribution: credit },
    ]),
  )
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  expect(JSON.parse(fs.readFileSync(file, 'utf8')).attributions).toEqual([credit])
})

it('keeps the official source and citations each record names, and whether it is provisional', () => {
  fs.rmSync(directory, { recursive: true })
  writeFiles(directory, vsDataReleaseFiles([record, { ...record, id: 'necrons.test.copied', data: { provisional: true } }]))
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  const kept = (JSON.parse(fs.readFileSync(file, 'utf8')) as { records: Record<string, unknown>[] }).records.map(
    ({ id, source, citations, provisional }) => ({ id, source, citations, provisional }),
  )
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
  fs.rmSync(directory, { recursive: true })
  writeFiles(directory, vsDataReleaseFiles([{ ...record, ...extra }]))
  expect(() => compactVsDataRelease(directory, `${directory}.json`)).toThrow('ability:necrons.test.phase-shift')
})

it('keeps each Stratagem’s typed facts, naming the Detachment it references', () => {
  fs.rmSync(directory, { recursive: true })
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
  writeFiles(
    directory,
    vsDataReleaseFiles([stratagem], 'MFM 1.6', [{ kind: 'detachment', id: 'adeptus-custodes.shadowkeepers', name: 'Shadowkeepers' }]),
  )
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  const [kept] = JSON.parse(fs.readFileSync(file, 'utf8')).stratagems
  expect([kept.detachment, kept.limit, kept.windows.length]).toEqual(['Shadowkeepers', 'battle', 2])
})

it('keeps the name of each weapon and core ability and core keyword, the keywords datasheets print', () => {
  fs.rmSync(directory, { recursive: true, force: true })
  writeFiles(
    directory,
    vsDataReleaseFiles([record], 'MFM 1.6', [
      { kind: 'weapon-ability', id: 'sustained-hits', name: 'Sustained Hits' },
      { kind: 'core-ability', id: 'deep-strike', name: 'Deep Strike' },
      { kind: 'core-keyword', id: 'mobile', name: 'Mobile' },
      { kind: 'detachment', id: 'space-marines.gladius', name: 'Gladius Task Force' },
    ]),
  )
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  expect(JSON.parse(fs.readFileSync(file, 'utf8')).keywords).toEqual({
    'weapon-ability:sustained-hits': 'Sustained Hits',
    'core-ability:deep-strike': 'Deep Strike',
    'core-keyword:mobile': 'Mobile',
  })
})

it('keeps where each rule of the rules documents reads and how a page addresses it', () => {
  fs.rmSync(directory, { recursive: true, force: true })
  const coreRule = (id: string, name: string, data: Record<string, unknown>) => ({
    kind: 'core-rule',
    id,
    name,
    aliases: [],
    summary: `${name} summary.`,
    data: { document: 'Core Rules', section: '15. Stratagems', ...data },
  })
  writeFiles(
    directory,
    vsDataReleaseFiles([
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
    ]),
  )
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  expect(JSON.parse(fs.readFileSync(file, 'utf8')).coreRules).toEqual([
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

it('keeps what each Detachment’s build prints, by the Detachment’s name', () => {
  fs.rmSync(directory, { recursive: true, force: true })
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
  writeFiles(directory, vsDataReleaseFiles([record, detachment], 'MFM 1.4'))
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  expect(JSON.parse(fs.readFileSync(file, 'utf8')).detachments).toEqual([
    {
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
  fs.rmSync(directory, { recursive: true, force: true })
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
  writeFiles(directory, vsDataReleaseFiles([marks], 'MFM 1.6', [khorne]))
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  const compact = JSON.parse(fs.readFileSync(file, 'utf8'))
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
  fs.rmSync(directory, { recursive: true, force: true })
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
  writeFiles(directory, vsDataReleaseFiles([leader, forward, lordKept], 'MFM 1.7', [daemons, sons, changeling, lord, lordDropped, retired]))
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  const records = bsdataRecordsIn(vsDataSummariesSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8'))), null)
  fs.rmSync(file)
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
  fs.rmSync(directory, { recursive: true, force: true })
  const absent = { kind: 'detachment', id: 'space-marines.tactical-brethren', name: 'Tactical Brethren', absent: true as const }
  writeFiles(directory, vsDataReleaseFiles([record], 'MFM 1.4', [absent]))
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  expect(JSON.parse(fs.readFileSync(file, 'utf8')).detachments).toEqual([
    { name: 'Tactical Brethren', absent: true, stratagems: [], stratagemsUnlisted: [], enhancements: [], enhancementsUnlisted: [] },
  ])
})

it('keeps each stat line’s base, its models named, and one no source prints or of an unknown form as none', () => {
  const roster = (kind: string, id: string, data: unknown, name = id) => ({ kind, id, name, aliases: [], category: 'rosters', data })
  const profile = (id: string, data: unknown) => ({ kind: 'unit-profile', id, aliases: [], category: 'profiles', data })
  fs.rmSync(directory, { recursive: true })
  writeFiles(
    directory,
    vsDataReleaseFiles([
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
    ]),
  )
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  const { units } = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.rmSync(file)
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
  const roster = (kind: string, id: string, data: unknown, name = id) => ({ kind, id, name, aliases: [], category: 'rosters', data })
  const files = vsDataReleaseFiles([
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
  fs.rmSync(directory, { recursive: true })
  writeFiles(directory, files)
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  const compact = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.rmSync(file)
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
  const roster = (kind: string, id: string, data: unknown, name = id) => ({ kind, id, name, aliases: [], category: 'rosters', data })
  const pool = (limit: number) => ({ count: 'models', limit, selectors: ['ADEPTUS ASTARTES INFANTRY'] })
  const files = vsDataReleaseFiles([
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
  fs.rmSync(directory, { recursive: true })
  writeFiles(directory, files)
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  const compact = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.rmSync(file)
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
  const roster = (kind: string, id: string, data: unknown, name = id) => ({ kind, id, name, aliases: [], category: 'rosters', data })
  const capacity = {
    loads: [
      [{ count: 'models', limit: 55, selectors: ['ADEPTUS ASTARTES INFANTRY', 'RHINO'], upTo: [{ limit: 1, selectors: ['RHINO'] }] }],
    ],
    space: [{ selectors: ['RHINO'], size: 25 }],
  }
  const files = vsDataReleaseFiles([
    record,
    roster('unit', unit, { sizes: [1] }),
    roster('model', `${unit}.sokar-pattern-stormbird`, { unit, min: 1, max: 1 }, 'Sokar-pattern Stormbird'),
    { kind: 'transport-profile', id: unit, aliases: [], category: 'profiles', data: { unit, capacity } },
  ])
  fs.rmSync(directory, { recursive: true })
  writeFiles(directory, files)
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  const compact = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.rmSync(file)
  expect(compact.units[unit].transport).toEqual(capacity)
})

it('keeps the models a transport seats by their Wounds, and names those it sizes by ID', () => {
  const unit = 'astra-militarum.arvus-lighter'
  const team = 'astra-militarum.death-korps-grenadier-squad.heavy-weapons-team'
  const roster = (kind: string, id: string, data: unknown, name = id) => ({ kind, id, name, aliases: [], category: 'rosters', data })
  const loads = [[{ count: 'models', limit: 12, selectors: ['INFANTRY'], byWounds: [{ limit: 2, selectors: ['DREADNOUGHT'] }] }]]
  const files = vsDataReleaseFiles([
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
  fs.rmSync(directory, { recursive: true })
  writeFiles(directory, files)
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  const compact = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.rmSync(file)
  expect(compact.units[unit].transport).toEqual({ loads, modelSpace: [{ models: ['Heavy Weapons Team'], size: 2 }] })
})

it('keeps every spelling the localisation gives a unit, its pieces, a Detachment and a force disposition, English first', () => {
  fs.rmSync(directory, { recursive: true })
  const entries = [
    { kind: 'unit', id: 'necrons.tomb-blades', name: 'Tomb Blades', aliases: ['bsdata.aa11.bb22'] },
    { kind: 'model', id: 'necrons.tomb-blades.tomb-blade', name: 'Tomb Blade', references: [{ kind: 'unit', id: 'necrons.tomb-blades' }] },
    // Offered only through a bundle, so only its ID places it under the unit.
    { kind: 'wargear', id: 'necrons.tomb-blades.particle-beamer', name: 'Particle Beamer' },
    { kind: 'detachment', id: 'necrons.pantheon-of-woe', name: 'Pantheon of Woe' },
  ]
  writeFiles(
    directory,
    vsDataReleaseFiles(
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
    ),
  )
  expect(vsDataReleaseErrors(directory)).toEqual([])
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  const compact = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.rmSync(file)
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
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  const compact = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.rmSync(file)
  expect(compact.dataBuild).toBe(981)
})

it('keeps a unit the identity aliases to a BSData entry, with no roster record, as a unit with nothing to show', () => {
  fs.rmSync(directory, { recursive: true })
  const devotee = { kind: 'unit', id: 'adepta-sororitas.inspiring-devotee', name: 'Inspiring Devotee', aliases: ['bsdata.68a5.7e40'] }
  writeFiles(directory, vsDataReleaseFiles([record], 'MFM 1.6', [devotee]))
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  const compact = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.rmSync(file)
  expect([compact.entries['unit:adepta-sororitas.inspiring-devotee'], compact.units['adepta-sororitas.inspiring-devotee']]).toEqual([
    ['bsdata.68a5.7e40'],
    { sizes: [], models: [], options: [] },
  ])
})

it('keeps the choices a unit’s models start with where they differ, by the option they are of', () => {
  const roster = (kind: string, id: string, data: unknown, name = id) => ({ kind, id, name, aliases: [], category: 'rosters', data })
  const unit = 'adeptus-mechanicus.servitor-battleclade'
  const files = vsDataReleaseFiles([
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
  fs.rmSync(directory, { recursive: true })
  writeFiles(directory, files)
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  const compact = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.rmSync(file)
  expect(compact.units[unit].options[0].defaults).toEqual([
    ['Heavy arc rifle', 1],
    ['Heavy bolter', 1],
  ])
})

it('keeps a limit a unit puts on several options together as a shared cap on each, as a Voidreaver squad’s special weapons', () => {
  const roster = (kind: string, id: string, data: unknown, name = id) => ({ kind, id, name, aliases: [], category: 'rosters', data })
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
  const files = vsDataReleaseFiles([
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
  fs.rmSync(directory, { recursive: true })
  writeFiles(directory, files)
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  const compact = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.rmSync(file)
  expect(compact.units[unit].options.map((kept: { caps?: unknown }) => kept.caps)).toEqual([
    [{ choices: ['Blaster'], max: 1, perModels: 5, shared: true }],
    [{ choices: ['Blaster', 'Shredder'], max: 1, perModels: 5, shared: true }],
  ])
})

describe('the words a served option gives the reference page and the builder', () => {
  const roster = (kind: string, id: string, data: unknown, name = id) => ({ kind, id, name, aliases: [], category: 'rosters', data })
  const unit = 'host.squad'
  const option = (id: string, data: Record<string, unknown>) =>
    roster('roster-option', `${unit}.${id}`, { unit, carrier: `${unit}.trooper`, per: 'carrier', choose: { min: 0, max: 1 }, ...data })
  const wargear = (...names: string[]) => names.map((name) => roster('wargear', `${unit}.${name.toLowerCase()}`, {}, name))
  /** The unit as the server serves it once the release is compacted. */
  function servedUnit(unitData: Record<string, unknown>, options: ReturnType<typeof option>[], models = { min: 5, max: 10 }) {
    fs.rmSync(directory, { recursive: true })
    writeFiles(
      directory,
      vsDataReleaseFiles([
        record,
        roster('unit', unit, { faction: 'host', keywords: [], ...unitData }),
        roster('model', `${unit}.trooper`, { unit, ...models, wargear: { [`${unit}.bolter`]: 1 } }, 'Trooper'),
        ...options,
        ...wargear('Bolter', 'Flamer', 'Melta', 'Banner', 'Plasma', 'Pistol'),
      ]),
    )
    const file = `${directory}.json`
    compactVsDataRelease(directory, file)
    // Read through the schema the server parses the snapshot with, so a field it drops loses its words here too.
    const served = vsDataUnitSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')).units[unit])
    fs.rmSync(file)
    return served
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
  const roster = (kind: string, id: string, data: unknown, name = id) => ({ kind, id, name, aliases: [], category: 'rosters', data })
  const unit = 'aeldari.corsair-voidreavers'
  const base = { unit, carrier: `${unit}.voidreaver`, per: 'carrier', choose: { min: 0, max: 1 } }
  const files = vsDataReleaseFiles([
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
  fs.rmSync(directory, { recursive: true })
  writeFiles(directory, files)
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  const compact = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.rmSync(file)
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
  const files = vsDataReleaseFiles([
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
  fs.rmSync(directory, { recursive: true })
  writeFiles(directory, files)
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  const compact = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.rmSync(file)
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
  fs.rmSync(directory, { recursive: true })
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
  writeFiles(directory, vsDataReleaseFiles([record], 'MFM 1.6', [unit('space-marines.land-raider'), unit('space-marines.rhino'), damaged]))
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  const compact = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.rmSync(file)
  expect([compact.units['space-marines.land-raider'].shared, compact.units['space-marines.rhino'].shared]).toEqual([
    ['shared.land-raider.damaged'],
    undefined,
  ])
})

it('keeps every save a profile holds, as one against ranged attacks and another against melee', () => {
  fs.rmSync(directory, { recursive: true })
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
  writeFiles(directory, vsDataReleaseFiles([record, profile]))
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  const compact = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.rmSync(file)
  expect(compact.units['drukhari.wyches'].invulnerableSaves).toEqual([
    { profile: 'drukhari.wyches', roll: 6, against: 'ranged' },
    { profile: 'drukhari.wyches', roll: 4, against: 'melee' },
  ])
})

it('keeps each datasheet and ability profile the identity marks absent from the rules version, by BSData ids', () => {
  fs.rmSync(directory, { recursive: true })
  const ancient = { kind: 'unit', id: 'blood-angels.ancient', name: 'Ancient', aliases: ['bsdata.cd69.af58'] }
  const banner = {
    kind: 'ability',
    id: 'blood-angels.ancient.astartes-banner',
    name: 'Astartes Banner',
    aliases: ['bsdata.4873.a8a2'],
    absent: true as const,
    references: [{ kind: 'unit', id: 'blood-angels.ancient' }],
  }
  writeFiles(directory, vsDataReleaseFiles([record], 'MFM 1.4', [ancient, banner]))
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  const compact = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.rmSync(file)
  expect(compact.absentAbilities).toEqual([['cd69-af58', '4873-a8a2']])
})

it('keeps an absent ability with no BSData alias by its datasheet and name, as several absent rows sharing one have none', () => {
  fs.rmSync(directory, { recursive: true })
  const ancient = { kind: 'unit', id: 'blood-angels.ancient', name: 'Ancient', aliases: ['bsdata.cd69.af58'] }
  const banner = {
    kind: 'ability',
    id: 'blood-angels.ancient.astartes-banner',
    name: 'Astartes Banners',
    absent: true as const,
    references: [{ kind: 'unit', id: 'blood-angels.ancient' }],
  }
  writeFiles(directory, vsDataReleaseFiles([record], 'MFM 1.4', [ancient, banner]))
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  const compact = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.rmSync(file)
  expect(compact.absentAbilityNames).toEqual([['cd69-af58', 'astarte-banner']])
})

it('keeps each detachment rule the identity marks absent from the rules version, by detachment and abilityKey', () => {
  fs.rmSync(directory, { recursive: true })
  const wrath = {
    kind: 'ability',
    id: 'space-marines.ironstorm-spearhead.armoured-wrath',
    name: 'Armoured Wrath',
    absent: true as const,
    references: [{ kind: 'detachment', id: 'space-marines.ironstorm-spearhead' }],
  }
  writeFiles(directory, vsDataReleaseFiles([record], 'MFM 1.4', [wrath]))
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  const compact = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.rmSync(file)
  expect(compact.absentDetachmentRules).toEqual([['space-marines.ironstorm-spearhead', 'armoured-wrath']])
})

it('reads a complete record with no summary of its own, as a mission card is, as having none', () => {
  fs.rmSync(directory, { recursive: true })
  writeFiles(directory, vsDataReleaseFiles([record, { ...record, id: 'necrons.test.card', summary: undefined, data: { text: 'none' } }]))
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  expect(JSON.parse(fs.readFileSync(file, 'utf8')).records.map(({ id }: { id: string }) => id)).toEqual(['necrons.test.phase-shift'])
})

it('reads a record whose summary VS Data holds as unresolved as having none', () => {
  fs.rmSync(directory, { recursive: true })
  writeFiles(
    directory,
    vsDataReleaseFiles([
      record,
      { ...record, id: 'necrons.test.held', summary: undefined, data: { summary: { unresolved: 'Repeated the official wording.' } } },
    ]),
  )
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  expect(JSON.parse(fs.readFileSync(file, 'utf8')).records.map(({ id }: { id: string }) => id)).toEqual(['necrons.test.phase-shift'])
})

it('keeps each record’s effect blocks beside its summaries, naming the rules they reference', () => {
  fs.rmSync(directory, { recursive: true })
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
  writeFiles(directory, vsDataReleaseFiles([ability], 'MFM 1.6', [{ kind: 'core-ability', id: 'deep-strike', name: 'Deep Strike' }]))
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  expect(JSON.parse(fs.readFileSync(vsDataEffectsPath(file), 'utf8')).effects).toEqual({
    'ability:necrons.test.phase-shift': { reminder: { timings: [{ at: 'turn-start', turn: 'own' }] }, references: ['Deep Strike'] },
  })
})

it('holds back an effect block Praetorium cannot read as unresolved', () => {
  fs.rmSync(directory, { recursive: true })
  const fields = { reminder: { timings: [{ at: 'turn-start', turn: 'own', during: 'the battle' }] } }
  writeFiles(directory, vsDataReleaseFiles([{ ...record, data: { facts: { format: 'vs-data-facts', version: '1', fields } } }]))
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  expect(JSON.parse(fs.readFileSync(vsDataEffectsPath(file), 'utf8')).effects['ability:necrons.test.phase-shift'].reminder).toEqual({
    unresolved: 'Praetorium cannot read this reminder block',
  })
})

// An older reader held back the whole options block on `picks` (vs-data#471); one it still can't read is held back so.
it('keeps a pick of another rule’s options under its rule’s name, and holds back one it cannot read', () => {
  const compacted = (to: string) => {
    fs.rmSync(directory, { recursive: true, force: true })
    const options = { offered: ['Doctrines'], picks: [{ rule: { kind: 'ability', id: 'space-marines.combat-doctrines' }, to }] }
    const fields = { options }
    writeFiles(
      directory,
      vsDataReleaseFiles([{ ...record, data: { facts: { format: 'vs-data-facts', version: '1', fields } } }], 'MFM 1.6', [
        { kind: 'ability', id: 'space-marines.combat-doctrines', name: 'Combat Doctrines' },
      ]),
    )
    const file = `${directory}.json`
    compactVsDataRelease(directory, file)
    return JSON.parse(fs.readFileSync(vsDataEffectsPath(file), 'utf8')).effects['ability:necrons.test.phase-shift'].options
  }
  expect([compacted('selected-friendly'), compacted('enemy')]).toEqual([
    { offered: ['Doctrines'], picks: [{ rule: 'Combat Doctrines', to: 'selected-friendly' }] },
    { unresolved: 'Praetorium cannot read this options block' },
  ])
})

// The pick limits: a reader that did not know one held back the whole options block, its unit picks and allowances too.
it('keeps a rule’s options beside each pick limit, naming every rule a limit is about', () => {
  fs.rmSync(directory, { recursive: true, force: true })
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
    data: { facts: { format: 'vs-data-facts', version: '1', fields: { options: { ...existing, ...limit } } } },
  }))
  writeFiles(directory, vsDataReleaseFiles(records, 'MFM 1.6', [{ ...doctrines, name: 'Combat Doctrines' }]))
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  const effects = JSON.parse(fs.readFileSync(vsDataEffectsPath(file), 'utf8')).effects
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
  const own = { rule: 'Combat Doctrines', to: 'unit' }
  const kept = { offeredOptions: ['Doctrines'], battleChoiceAllowances: [{ options: 'Doctrines', extra: 1 }], choicePicks: [own] }
  expect(Object.keys(limits).map(factsOf)).toEqual([
    {
      ...kept,
      choiceSelection: {
        ...harbingers,
        at: [{ moment: 'battle-start' }, { moment: 'phase-start', phase: 'command', turn: 'your-turn', rounds: [1, 2, 4] }],
      },
    },
    { ...kept, choiceExtraUses: [{ rule: 'Combat Doctrines', options: ['Assault Doctrine'], count: 1, whileArmyHas: ['MARNEUS CALGAR'] }] },
    { ...kept, choicePicks: [own, { ...unitsPick, rule: 'Combat Doctrines' }] },
    {
      ...kept,
      choiceOverrides: [
        { rule: 'Combat Doctrines', selection: { ...eachRound, at: [{ moment: 'round-start', phase: null, turn: 'either' }] } },
      ],
    },
    { ...kept, choiceRestrictions: [{ rule: 'Combat Doctrines', only: ['Assault Doctrine'], units: ['DEATH COMPANY'] }] },
  ])
})

// Code Chivalric's Oath is a Deed and a Quality, each picked on its own as Read Mission Objectives ends, and Heroes of
// Legend puts its own selection in place (vs-data selection.parts): a reader that refused either held back both blocks.
it('compiles a selection in parts at Read Mission Objectives, and an override of it, inside a whole an older reader takes', () => {
  fs.rmSync(directory, { recursive: true })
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
      data: { facts: { format: 'vs-data-facts', version: '1', fields: { options: { selection: oath } } } },
    },
    {
      ...record,
      id: 'imperial-knights.questoris-companions.heroes-of-legend',
      name: 'Heroes of Legend',
      data: { facts: { format: 'vs-data-facts', version: '1', fields: { options: { overrides: [{ rule: code, selection: heroes }] } } } },
    },
  ]
  writeFiles(directory, vsDataReleaseFiles(records, 'MFM 1.7'))
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  const effects = JSON.parse(fs.readFileSync(vsDataEffectsPath(file), 'utf8')).effects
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
  fs.rmSync(directory, { recursive: true })
  const roster = { movement: ['advance-and-charge'], splitsUnit: { selectors: ['KABALITE WARRIORS'], unsplitOnly: true } }
  const fields = { roster }
  writeFiles(directory, vsDataReleaseFiles([{ ...record, data: { facts: { format: 'vs-data-facts', version: '1', fields } } }]))
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  expect(JSON.parse(fs.readFileSync(vsDataEffectsPath(file), 'utf8')).effects['ability:necrons.test.phase-shift'].roster).toEqual(roster)
})

// A Stratagem's Battle-shock entry may leave out its trigger only where VS Data types the When it then takes (vs-data#337).
it('reads a Battle-shock entry with no trigger only on a Stratagem whose When is typed, its after too', () => {
  fs.rmSync(directory, { recursive: true })
  const battleShock = { tests: [{ to: 'hit' }], clears: [{ to: 'unit', after: 'shooting' }] }
  const withFields = (id: string, fields: Record<string, unknown>) => ({
    ...record,
    id: `necrons.test.${id}`,
    data: { facts: { format: 'vs-data-facts', version: '1', fields: { ...fields, battleShock } } },
  })
  const stratagem = (when: unknown) => ({ stratagem: { limit: 'phase', when, target: { unresolved: 'Not typed.' } } })
  writeFiles(
    directory,
    vsDataReleaseFiles([
      withFields('typed', stratagem({ at: 'phase', after: 'enemy-shot' })),
      withFields('typed-no-after', stratagem({ at: 'phase-start' })),
      withFields('untyped-after', stratagem({ at: 'phase', after: { unresolved: 'Not typed.' } })),
      withFields('untyped-when', stratagem({ unresolved: 'Not typed.' })),
      withFields('ability', {}),
    ]),
  )
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  const { effects } = JSON.parse(fs.readFileSync(vsDataEffectsPath(file), 'utf8'))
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
  fs.rmSync(directory, { recursive: true })
  const wargear = ['imperial-knights.test.chainsword', 'imperial-knights.test.spear']
  const attacks = { role: 'attacker', attacks: ['melee'], characteristic: { name: 'attacks', add: 2 } }
  const combat = {
    readings: [{ choices: [{ conditions: [{ kind: 'carries', wargear }], effects: [attacks] }], default: 0, roles: ['attacker'] }],
    trees: [[{ reading: 0 }]],
    contexts: { 'own.one.known': 0 },
  }
  const thundercharge = {
    ...record,
    id: 'imperial-knights.test.thundercharge',
    data: { facts: { format: 'vs-data-facts', version: '1', fields: { combat } } },
  }
  writeFiles(
    directory,
    vsDataReleaseFiles([thundercharge], undefined, [
      { kind: 'wargear', id: wargear[0]!, name: 'Bellatus reaper chainsword' },
      { kind: 'wargear', id: wargear[1]!, name: 'Thundershock spear' },
    ]),
  )
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  const { effects } = JSON.parse(fs.readFileSync(vsDataEffectsPath(file), 'utf8'))
  const choices = textFactsOfVsData(effects['ability:imperial-knights.test.thundercharge']).combat?.leaves[0]?.compiled?.choices
  expect(choices?.map(({ label, carries }) => ({ label, carries }))).toEqual([
    { label: 'Carries Bellatus reaper chainsword and Thundershock spear', carries: wargear },
  ])
})

// VS Data types moving over every model and terrain (vs-data#372), as the Translocation Shroud does beside its fixed Advance,
// and a Stratagem's Battle-shock test for the unit its When names (vs-data#383), as Grav-inhibitor Field's charging unit.
it('reads moving over every model and terrain, and a Battle-shock test for the unit a typed When names', () => {
  fs.rmSync(directory, { recursive: true })
  const movement = [
    { kind: 'roll', to: 'unit', roll: 'advance', fixed: 6 },
    { kind: 'move-over', to: 'unit', anyModel: true, anyTerrain: true },
  ]
  const battleShock = { tests: [{ to: 'triggering' }] }
  const withFields = (id: string, fields: Record<string, unknown>) => ({
    ...record,
    id: `necrons.test.${id}`,
    data: { facts: { format: 'vs-data-facts', version: '1', fields } },
  })
  const stratagem = (when: unknown) => ({ stratagem: { limit: 'phase', when, target: { unresolved: 'Not typed.' } }, battleShock })
  writeFiles(
    directory,
    vsDataReleaseFiles([
      withFields('shroud', { movement }),
      withFields('charge', stratagem({ at: 'phase', after: 'enemy-declared-charge' })),
      withFields('no-after', stratagem({ at: 'phase-start' })),
      withFields('ability', { battleShock }),
    ]),
  )
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  const { effects } = JSON.parse(fs.readFileSync(vsDataEffectsPath(file), 'utf8'))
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
  fs.rmSync(directory, { recursive: true })
  const target = { count: 1, entity: 'unit', keywords: ['NECRONS'], side: 'friendly' }
  const extraAttacks = [{ kind: 'after-destroyed', attack: 'fight', to: 'unit', when: 'with-unit', lasts: 'phase' }]
  const withFields = (id: string, fields: Record<string, unknown>) => ({
    ...record,
    id: `necrons.test.${id}`,
    data: {
      facts: {
        format: 'vs-data-facts',
        version: '1',
        fields: { stratagem: { limit: 'phase', when: { at: 'phase', after: 'enemy-fought' }, target }, ...fields },
      },
    },
  })
  const enemyChanges = [{ units: 'selected', withinInches: 12, after: 'stratagem-used', lasts: 'phase', changes: { move: -2 } }]
  const enemy = { limit: 'phase', when: { at: 'phase', after: 'enemy-set-up' }, target: { ...target, side: 'enemy' } }
  writeFiles(
    directory,
    vsDataReleaseFiles([
      withFields('fights', { extraAttacks, combat: null }),
      withFields('nothing', { combat: null }),
      withFields('slows', { enemyChanges, stratagem: enemy }),
    ]),
  )
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  const { effects } = JSON.parse(fs.readFileSync(vsDataEffectsPath(file), 'utf8'))
  expect(['fights', 'nothing', 'slows'].map((id) => effects[`ability:necrons.test.${id}`])).toEqual([
    { extraAttacks, combat: null, stratagemTarget: target },
    { combat: null },
    { enemyChanges },
  ])
})

// VS Data facts v1 grew by two optional fields (vs-data#383, vs-data#331), which a reader before them holds back.
it('reads mortal wounds for the unit a typed When names, and wargear a model carries more than one of', () => {
  fs.rmSync(directory, { recursive: true })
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
  const withFields = (id: string, fields: Record<string, unknown>) => ({
    ...record,
    id: `drukhari.test.${id}`,
    data: { facts: { format: 'vs-data-facts', version: '1', fields } },
  })
  writeFiles(
    directory,
    vsDataReleaseFiles(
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
    ),
  )
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  const { effects } = JSON.parse(fs.readFileSync(vsDataEffectsPath(file), 'utf8'))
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
  fs.rmSync(directory, { recursive: true })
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
  writeFiles(
    directory,
    vsDataReleaseFiles(
      timings.map((timing) => ({
        ...record,
        id: `drukhari.test.${timing}`,
        data: { facts: { format: 'vs-data-facts', version: '1', fields: fields(timing) } },
      })),
    ),
  )
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  const { effects } = JSON.parse(fs.readFileSync(vsDataEffectsPath(file), 'utf8'))
  expect(timings.map((timing) => effects[`ability:drukhari.test.${timing}`].combat.unresolved)).toEqual(
    timings.map(() => 'Praetorium cannot read this combat block'),
  )
})

// A rule may act in a fight through a field Praetorium does not know, so compaction keeps a marker of it beside the
// blocks it reads, and the simulator never takes such a rule as acting only outside a fight.
it('keeps a field it cannot read as a marker beside the blocks it reads', () => {
  fs.rmSync(directory, { recursive: true })
  const fields = { roster: { movement: ['advance-and-charge'] }, teleports: { units: ['NECRONS'] }, detail: 'Words.' }
  writeFiles(directory, vsDataReleaseFiles([{ ...record, data: { facts: { format: 'vs-data-facts', version: '1', fields } } }]))
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  expect(JSON.parse(fs.readFileSync(vsDataEffectsPath(file), 'utf8')).effects['ability:necrons.test.phase-shift']).toEqual({
    roster: { movement: ['advance-and-charge'] },
    unread: ['teleports'],
  })
})

// The battle reads a CP gain, so compaction keeps it as a block, and the simulator leaves out a rule that only gains CP
// and moves rather than list it as not calculated.
it('reads a CP gain as a block that acts outside a fight', () => {
  const release = path.join(directory, 'release')
  const cpGain = { timing: { at: 'phase-start', phase: 'command', turn: 'own' }, condition: 'on-battlefield' }
  const fields = { roster: { movement: ['advance-and-charge'] }, cpGain }
  writeFiles(release, vsDataReleaseFiles([{ ...record, data: { facts: { format: 'vs-data-facts', version: '1', fields } } }]))
  const file = path.join(directory, 'summary.json')
  compactVsDataRelease(release, file)
  const blocks = JSON.parse(fs.readFileSync(vsDataEffectsPath(file), 'utf8')).effects['ability:necrons.test.phase-shift']
  expect([blocks, actsOutsideCombat(textFactsOfVsData(blocks))]).toEqual([fields, true])
})

// What a rule changes about Fire Overwatch and Heroic Intervention (vs-data#267) is kept as a block. The simulator leaves out
// a rule that only changes them rather than list it as not calculated: Fire Overwatch itself reads the Hit rolls it gives.
it('reads a coreStratagems block as one that acts outside a fight', () => {
  const release = path.join(directory, 'release')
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
  writeFiles(release, vsDataReleaseFiles([{ ...record, data: { facts: { format: 'vs-data-facts', version: '1', fields } } }]))
  const file = path.join(directory, 'summary.json')
  compactVsDataRelease(release, file)
  const blocks = JSON.parse(fs.readFileSync(vsDataEffectsPath(file), 'utf8')).effects['ability:necrons.test.phase-shift']
  expect([blocks, actsOutsideCombat(textFactsOfVsData(blocks))]).toEqual([fields, true])
  expect(textFactsOfVsData(blocks).overwatchHits).toEqual([
    { hitsOn: 5 },
    { hitsOn: 4, when: 'On an objective marker you control' },
    { hitsOn: 3, led: true, keywords: ['GUARDIANS'] },
  ])
})

// Destroyed models a rule brings back (vs-data#268) return after the phase's attacks or in another phase, so compaction
// keeps them as a block and the simulator leaves out a rule that only brings them back rather than list it as not calculated.
it('reads a restores block as one that acts outside a fight', () => {
  const release = path.join(directory, 'release')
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
  writeFiles(release, vsDataReleaseFiles([{ ...record, data: { facts: { format: 'vs-data-facts', version: '1', fields } } }]))
  const file = path.join(directory, 'summary.json')
  compactVsDataRelease(release, file)
  const blocks = JSON.parse(fs.readFileSync(vsDataEffectsPath(file), 'utf8')).effects['ability:necrons.test.phase-shift']
  expect([blocks, actsOutsideCombat(textFactsOfVsData(blocks))]).toEqual([fields, true])
})

// The Army Faction a rule holds under and the Faction keyword it gives are stated only in `detail`, which compaction
// otherwise drops; a datasheet's copy of the rule and an allied unit's army rules read them.
it('keeps the Army Faction and the Faction keyword a record’s detail states beside its blocks', () => {
  fs.rmSync(directory, { recursive: true })
  const ofDetail = (id: string, detail: unknown) => ({
    ...record,
    id: `necrons.test.${id}`,
    data: { facts: { format: 'vs-data-facts', version: '1', fields: { combat: null, detail } } },
  })
  writeFiles(
    directory,
    vsDataReleaseFiles([
      ofDetail('own', { armyFaction: 'NECRONS', kind: 'aura' }),
      ofDetail('conditioned', { condition: { armyFaction: 'NECRONS' } }),
      ofDetail('replaced', { replace: { CRYPTEK: 'NECRONS', LYCHGUARD: 'NECRONS' }, replacementFactionKeyword: 'NECRONS' }),
      ofDetail('worded', 'Words.'),
    ]),
  )
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  const { effects } = JSON.parse(fs.readFileSync(vsDataEffectsPath(file), 'utf8'))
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

describe('an attachment block that gives a role', () => {
  // Attachment legality places a role only on a list of units alone, so any other role must stop the release.
  const compacted = (attachment: Record<string, unknown>) => {
    fs.rmSync(directory, { recursive: true, force: true })
    const fields = { attachment }
    writeFiles(directory, vsDataReleaseFiles([{ ...record, data: { facts: { format: 'vs-data-facts', version: '1', fields } } }]))
    const file = `${directory}.json`
    compactVsDataRelease(directory, file)
    return JSON.parse(fs.readFileSync(vsDataEffectsPath(file), 'utf8')).effects['ability:necrons.test.phase-shift'].attachment
  }

  it('stops the release for a role beside anything but its units, or one VS Data does not name', () => {
    for (const attachment of [
      { units: ['DESTROYERS'], role: 'supports', substitutes: ['TACTICAL SQUAD'] },
      { units: ['DESTROYERS'], role: 'supports', requiresLeader: true },
      { units: ['DESTROYERS'], role: 'support' },
    ])
      expect(() => compacted(attachment)).toThrow(/ability:necrons\.test\.phase-shift.*role/)
  })

  it('keeps a role beside only its units', () => {
    expect(compacted({ units: ['DESTROYERS'], role: 'supports' })).toEqual({ units: ['DESTROYERS'], role: 'supports' })
  })

  it('still holds back an attachment block it cannot read that gives no role', () => {
    expect(compacted({ units: ['DESTROYERS'], during: 'the battle' })).toEqual({
      unresolved: 'Praetorium cannot read this attachment block',
    })
  })
})

it('keeps each Enhancement’s eligibility from its rule facts, under its Detachment, with the roster definitions', () => {
  const eligibility = { basis: 'app-eligibility-rows', anyOf: [{ keywords: ['CAPTAIN'] }] }
  fs.rmSync(directory, { recursive: true })
  writeFiles(
    directory,
    vsDataReleaseFiles([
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
    ]),
  )
  const file = `${directory}.construction.json`
  writeVsDataConstruction(directory, file)
  expect(vsDataConstructionSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8'))).definitions.enhancement).toEqual({
    'necrons.test.relic': { name: 'Relic', data: { type: 'model', points: 10, eligibility, automatic: true, detachment: 'necrons.test' } },
  })
})

it('gives a piece of wargear each unit ability whose identity entry references it', () => {
  fs.rmSync(directory, { recursive: true })
  const shield = {
    kind: 'wargear',
    id: 'necrons.test.shield',
    name: 'Shield',
    aliases: [],
    category: 'rosters',
    data: { formatVersion: 2 },
  }
  const ward = { kind: 'ability', id: 'necrons.test.ward', name: 'Ward', references: [{ kind: 'wargear', id: 'necrons.test.shield' }] }
  writeFiles(directory, vsDataReleaseFiles([shield], 'MFM 1.6', [ward]))
  const file = `${directory}.construction.json`
  writeVsDataConstruction(directory, file)
  expect(
    vsDataConstructionSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8'))).definitions.wargear?.['necrons.test.shield']?.data.rules,
  ).toEqual(['necrons.test.ward'])
})

it('keeps the rules a piece of wargear’s own record names beside the abilities that name it', () => {
  fs.rmSync(directory, { recursive: true })
  const data = { formatVersion: 2, rules: ['necrons.test.gift'] }
  const shield = { kind: 'wargear', id: 'necrons.test.shield', name: 'Shield', aliases: [], category: 'rosters', data }
  const ward = { kind: 'ability', id: 'necrons.test.ward', name: 'Ward', references: [{ kind: 'wargear', id: 'necrons.test.shield' }] }
  writeFiles(directory, vsDataReleaseFiles([shield], 'MFM 1.6', [ward]))
  const file = `${directory}.construction.json`
  writeVsDataConstruction(directory, file)
  expect(
    vsDataConstructionSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8'))).definitions.wargear?.['necrons.test.shield']?.data.rules,
  ).toEqual(['necrons.test.gift', 'necrons.test.ward'])
})

it('gives a unit the unit abilities whose identity entries reference it', () => {
  fs.rmSync(directory, { recursive: true })
  const blades = { kind: 'unit', id: 'necrons.blades', name: 'Blades', aliases: [], category: 'rosters', data: { faction: 'necrons' } }
  const evasion = { kind: 'ability', id: 'necrons.blades.evasion', name: 'Evasion', aliases: [], data: { ruleType: 'unit-ability' } }
  const linked = { kind: 'ability', id: 'necrons.blades.evasion', name: 'Evasion', references: [{ kind: 'unit', id: 'necrons.blades' }] }
  writeFiles(directory, vsDataReleaseFiles([blades, evasion], 'MFM 1.6', [linked]))
  const file = `${directory}.construction.json`
  writeVsDataConstruction(directory, file)
  expect(
    vsDataConstructionSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8'))).definitions.unit?.['necrons.blades']?.data.abilities,
  ).toEqual(['necrons.blades.evasion'])
})

it('leaves a provisional unit ability out of the unit’s own, as VS Data does not say whether it is a choice', () => {
  fs.rmSync(directory, { recursive: true })
  const blades = { kind: 'unit', id: 'necrons.blades', name: 'Blades', aliases: [], category: 'rosters', data: { faction: 'necrons' } }
  const copied = {
    kind: 'ability',
    id: 'necrons.blades.copied',
    name: 'Copied',
    aliases: [],
    data: { ruleType: 'unit-ability', provisional: true },
  }
  const linked = { kind: 'ability', id: 'necrons.blades.copied', name: 'Copied', references: [{ kind: 'unit', id: 'necrons.blades' }] }
  writeFiles(directory, vsDataReleaseFiles([blades, copied], 'MFM 1.6', [linked]))
  const file = `${directory}.construction.json`
  writeVsDataConstruction(directory, file)
  expect(
    vsDataConstructionSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8'))).definitions.unit?.['necrons.blades']?.data.abilities,
  ).toBeUndefined()
})

it('gives no unit an ability its rules version marks absent, as the Captain on Bike lacks the Relic Shield', () => {
  fs.rmSync(directory, { recursive: true })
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
  writeFiles(directory, vsDataReleaseFiles([captain], 'MFM 1.6', [shield]))
  const file = `${directory}.construction.json`
  writeVsDataConstruction(directory, file)
  expect(
    vsDataConstructionSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8'))).definitions.unit?.['sm.captain-on-bike']?.data.abilities,
  ).toBeUndefined()
})

it('gives a Detachment each detachment rule naming it', () => {
  fs.rmSync(directory, { recursive: true })
  const pantheon = {
    kind: 'detachment',
    id: 'necrons.pantheon',
    name: 'Pantheon',
    aliases: [],
    category: 'rosters',
    data: { faction: 'necrons' },
  }
  const data = { ruleType: 'detachment-rule', detachment: { kind: 'detachment', id: 'necrons.pantheon' } }
  writeFiles(directory, vsDataReleaseFiles([pantheon, { kind: 'ability', id: 'necrons.pantheon.woe', name: 'Woe', aliases: [], data }]))
  const file = `${directory}.construction.json`
  writeVsDataConstruction(directory, file)
  expect(
    vsDataConstructionSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8'))).definitions.detachment?.['necrons.pantheon']?.data.rules,
  ).toEqual(['necrons.pantheon.woe'])
})

// VS Data files an army rule under its faction's id, as `necrons.reanimation-protocols`; its faction lists it, as a
// Detachment lists its rules, so the rules reference reads a faction's army rules by VS Data id.
it('gives a faction each army rule filed under its id', () => {
  fs.rmSync(directory, { recursive: true })
  const necrons = { kind: 'faction', id: 'necrons', name: 'Necrons', aliases: [], category: 'rosters', data: {} }
  const armyRule = (id: string) => ({ kind: 'ability', id, name: id, aliases: [], data: { ruleType: 'army-rule' } })
  writeFiles(directory, vsDataReleaseFiles([necrons, armyRule('necrons.reanimation-protocols'), armyRule('necrons.command-protocols')]))
  const file = `${directory}.construction.json`
  writeVsDataConstruction(directory, file)
  expect(
    vsDataConstructionSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8'))).definitions.faction?.['necrons']?.data.armyRules,
  ).toEqual(['necrons.command-protocols', 'necrons.reanimation-protocols'])
})

// A faction's army rules aren't all printed on each of its datasheets, so a unit holds only those whose entries name it.
it('gives a unit the army rules whose identity entries reference it, and none of its faction’s others', () => {
  fs.rmSync(directory, { recursive: true })
  const blades = { kind: 'unit', id: 'necrons.blades', name: 'Blades', aliases: [], category: 'rosters', data: { faction: 'necrons' } }
  const armyRule = (id: string) => ({ kind: 'ability', id, name: id, aliases: [], data: { ruleType: 'army-rule' } })
  const linked = {
    kind: 'ability',
    id: 'necrons.reanimation-protocols',
    name: 'Reanimation Protocols',
    references: [{ kind: 'unit', id: 'necrons.blades' }],
  }
  writeFiles(
    directory,
    vsDataReleaseFiles([blades, armyRule('necrons.reanimation-protocols'), armyRule('necrons.command-protocols')], 'MFM 1.6', [linked]),
  )
  const file = `${directory}.construction.json`
  writeVsDataConstruction(directory, file)
  const unit = vsDataConstructionSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8'))).definitions.unit?.['necrons.blades']?.data
  expect([unit?.armyRules, unit?.abilities]).toEqual([['necrons.reanimation-protocols'], undefined])
})

it('gives a Crucible unit the provisional abilities that reference it and name no wargear, and no other unit any', () => {
  fs.rmSync(directory, { recursive: true })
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
  writeFiles(
    directory,
    vsDataReleaseFiles(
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
    ),
  )
  const file = `${directory}.construction.json`
  writeVsDataConstruction(directory, file)
  const units = vsDataConstructionSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8'))).definitions.unit
  expect([units?.['necrons.champion']?.data.abilities, units?.['necrons.blades']?.data.abilities]).toEqual([
    ['necrons.champion.duel'],
    undefined,
  ])
})

it('keeps each Combat Patrol whole, under its Detachment’s ID', () => {
  fs.rmSync(directory, { recursive: true })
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
  writeFiles(directory, vsDataReleaseFiles([detachment, patrol]))
  const file = `${directory}.construction.json`
  writeVsDataConstruction(directory, file)
  const definitions = vsDataDefinitions(vsDataConstructionSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8'))))
  expect(definitions.get('combat-patrol', id)).toEqual({ id, name: 'Test Guard', data })
})

it('gives a Combat Patrol’s rules their names, types and Stratagem timing, and keeps their words apart from its army’s', () => {
  fs.rmSync(directory, { recursive: true })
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
  writeFiles(directory, vsDataReleaseFiles([detachment, patrol, shared, rule('Stride', { ruleType: 'unit-ability' }), ward, advance]))
  const file = `${directory}.json`
  writeVsDataConstruction(directory, `${directory}.construction.json`)
  const construction = vsDataConstructionSchema.parse(JSON.parse(fs.readFileSync(`${directory}.construction.json`, 'utf8')))
  expect(vsDataDefinitions(construction).get('combat-patrol', id)?.data).toMatchObject({
    units: [{ abilities: [{ kind: 'patrol-rule', id: `${id}.stride`, name: 'Stride', ruleType: 'unit-ability' }] }],
    rules: [
      { kind: 'ability', id: shared.id, name: 'Protocols', ruleType: 'army-rule' },
      { kind: 'patrol-rule', id: `${id}.ward`, name: 'Ward', ruleType: 'enhancement' },
      { kind: 'patrol-rule', id: `${id}.advance`, name: 'Advance', stratagem: { cp: 1, phases: ['movement'], turn: 'own' } },
    ],
  })
  compactVsDataRelease(directory, file)
  const compact = vsDataSummariesSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')))
  expect(compact.records.filter(({ kind }) => kind === 'patrol-rule').map(({ summary }) => summary)).toEqual([
    'What Advance does.',
    'What Stride does.',
  ])
  // The Stratagems any army's Detachment is offered from.
  expect(compact.stratagems).toEqual([])
})

// The prices revision hashes this file, so an empty kind would reprice every stored list for nothing.
it('writes no Combat Patrol kind for a release without one', () => {
  const file = `${directory}.construction.json`
  writeVsDataConstruction(directory, file)
  expect(vsDataConstructionSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8'))).definitions).not.toHaveProperty('combat-patrol')
})

it('names the units the identity marks absent from the rules version as unavailable', () => {
  fs.rmSync(directory, { recursive: true })
  writeFiles(directory, vsDataReleaseFiles([record], 'MFM 1.6', [{ kind: 'unit', id: 'necrons.dropped', name: 'Dropped', absent: true }]))
  const file = `${directory}.construction.json`
  writeVsDataConstruction(directory, file)
  expect(vsDataConstructionSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8'))).unavailable).toEqual(['necrons.dropped'])
})

it('keeps each weapon profile under its unit, named for its mode, with the values VS Data prints', () => {
  fs.rmSync(directory, { recursive: true })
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
  writeFiles(
    directory,
    vsDataReleaseFiles([
      { kind: 'weapon-profile', id: 'necrons.warriors.standard', name: 'Standard', aliases: [], category: 'profiles', data },
    ]),
  )
  const file = `${directory}.construction.json`
  writeVsDataConstruction(directory, file)
  const definitions = vsDataDefinitions(vsDataConstructionSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8'))))
  expect(definitions.weaponProfilesOf('necrons.warriors')).toEqual([{ id: 'necrons.warriors.standard', name: 'Standard', data }])
})

it('reads a retired unit as the one unit it is replaced by', () => {
  fs.rmSync(directory, { recursive: true })
  const retired = { kind: 'unit', id: 'necrons.old', name: 'Old', retired: { replacedBy: ['necrons.new'] } }
  writeFiles(directory, vsDataReleaseFiles([record], 'MFM 1.6', [retired]))
  const file = `${directory}.construction.json`
  writeVsDataConstruction(directory, file)
  expect(vsDataConstructionSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8'))).replacements).toEqual({ 'necrons.old': 'necrons.new' })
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
  fs.rmSync(directory, { recursive: true })
  writeFiles(
    directory,
    vsDataReleaseFiles([record, { kind: 'deployment-map', id: deployment.id, aliases: [], category: 'terrain', data: deployment }]),
  )
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  expect(JSON.parse(fs.readFileSync(file, 'utf8')).terrain.map(({ id }: { id: string }) => id)).toEqual([deployment.id])
})

it('keeps the actions a mission pack says when each can start, leaving out one it cannot read', () => {
  fs.rmSync(directory, { recursive: true })
  const action = { id: 'test-pack.cleanse', name: 'Cleanse', card: 'test-pack.cleanse', starts: { phase: 'shooting', turn: 'own' } }
  const unreadable = { ...action, id: 'test-pack.unknown', starts: { phase: 'deployment', turn: 'own' } }
  const pack = {
    kind: 'mission-pack',
    id: 'test-pack',
    aliases: [],
    category: 'mission-packs',
    data: { ...missionPack(), actions: [action, unreadable] },
  }
  writeFiles(directory, vsDataReleaseFiles([record, pack]))
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  const compact = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.rmSync(file)
  expect(compact.missionPacks[0].actions).toEqual([{ ...action, aliases: [] }])
})

// Combat Patrol picks each primary by Detachment, and every pack states its battles' length and bonus (#2351).
it('keeps a pack’s battle rounds, battle ready bonus and each primary’s Detachment, refusing numbers battles do not play', () => {
  const compacted = (parts: Record<string, unknown>) => {
    fs.rmSync(directory, { recursive: true, force: true })
    const pack = { kind: 'mission-pack', id: 'test-pack', aliases: [], category: 'mission-packs', data: { ...missionPack(), ...parts } }
    writeFiles(directory, vsDataReleaseFiles([record, pack]))
    const file = `${directory}.json`
    compactVsDataRelease(directory, file)
    const compact = JSON.parse(fs.readFileSync(file, 'utf8'))
    fs.rmSync(file)
    return compact.missionPacks[0]
  }
  const primary = { id: 'test-pack.strike', name: 'Strike', aliases: [], detachment: 'necrons.awakened-dynasty', pairings: [], awards: [] }
  const kept = compacted({ battleRounds: { count: 5 }, battleReady: { vp: 10 }, primaries: [primary] })
  expect([kept.battleRounds, kept.battleReady, kept.primaries[0].detachment]).toEqual([
    { count: 5 },
    { vp: 10 },
    'necrons.awakened-dynasty',
  ])
  expect(() => compacted({ battleRounds: { count: 4 } })).toThrow('lasts 4 battle rounds')
  expect(() => compacted({ battleReady: { vp: 5 } })).toThrow('pays 5 VP battle ready')
})

it('compacts core rules that print the CP, Fixed Missions and New Orders battles play, or none, refusing others', () => {
  const compacted = (id: string, fields?: Record<string, unknown>, version = '1') => {
    fs.rmSync(directory, { recursive: true, force: true })
    const facts = fields && { facts: { format: 'vs-data-facts', version, fields } }
    writeFiles(directory, vsDataReleaseFiles([record, { kind: 'core-rule', id, aliases: [], summary: 'A core rule.', data: facts }]))
    const file = `${directory}.json`
    compactVsDataRelease(directory, file)
    fs.rmSync(file)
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
    expect(() => compacted(id, fields)).not.toThrow()
  expect(() => compacted('gain-core-cp', { coreCp: { cp: 2 } })).toThrow('gains 2 CP a Command phase; battles gain 1')
  expect(() => compacted('chapter-approved.select-secondary-missions', { secondaryChoice: { fixed: 3 } })).toThrow('picks 3 Fixed Missions')
  expect(() => compacted(tactical, { tacticalSwap: { ...swap, cp: 2 } })).toThrow('swaps a tactical mission for 2 CP')
  expect(() => compacted(tactical, { tacticalSwap: { ...swap, perBattle: 2 } })).toThrow('1 CP, twice a battle,')
  expect(() => compacted(tactical, { tacticalSwap: { ...swap, phase: 'movement' } })).toThrow('in the movement phase')
  expect(() => compacted(tactical, { tacticalSwap: { ...swap, discard: 2 } })).toThrow('discarding 2 and drawing 1')
  expect(() => compacted(tactical, { tacticalSwap: { ...swap, draw: 2 } })).toThrow('discarding 1 and drawing 2')
  expect(() => compacted('gain-core-cp', { coreCp: { cp: '1' } })).toThrow('gives a coreCp this build cannot read')
  expect(() => compacted('gain-core-cp', { coreCp: { cp: 1 } }, '2')).toThrow('gives vs-data-facts this build cannot read')
})

it('joins the separate objective setup to its pack and layout when compacting a release', () => {
  const layouts = ['test-layout-a', 'test-layout-b'].map((id) => ({ id, name: id, deployments: [], aliases: [] }))
  const first = { home: ['attacker'], expansion: ['defender'], central: 2, page: '4' }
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
  writeFiles(directory, vsDataReleaseFiles([record, pack, setup]))
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  const compact = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.rmSync(file)
  expect(compact.missionPacks[0].hasObjectiveSetups).toBe(true)
  expect(compact.missionPacks[0].layouts.map((layout: { objectiveSetup?: unknown }) => layout.objectiveSetup)).toEqual([
    { home: first.home, expansion: first.expansion, central: 2, source: { title: 'An app build', page: '4' } },
    undefined,
  ])
})

it('names a model’s wargear by its own record where another kind of record shares its ID', () => {
  const roster = (kind: string, id: string, data: unknown, name = id) => ({ kind, id, name, aliases: [], category: 'rosters', data })
  const unit = 'chaos-daemons.pink-horrors'
  const flames = `${unit}.coruscating-pink-flames`
  const files = vsDataReleaseFiles([
    roster('unit', unit, { sizes: [10] }),
    roster('model', `${unit}.pink-horror`, { unit, min: 10, max: 10, wargear: { [flames]: 1 } }, 'Pink Horror'),
    roster('wargear', flames, {}, 'Coruscating pink flames'),
    // An ability whose ID is the wargear's, spelled otherwise, listed after it.
    { ...record, id: flames, name: 'Coruscating Pink Flames' },
  ])
  fs.rmSync(directory, { recursive: true })
  writeFiles(directory, files)
  const file = `${directory}.json`
  compactVsDataRelease(directory, file)
  const compact = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.rmSync(file)
  expect(compact.units[unit].models[0].wargear).toEqual([['Coruscating pink flames', 1]])
})
