import { describe, expect, it } from 'vitest'
import { textToken } from '../core/sourceText'
import type { LoadedCatalogue } from '../shared/catalogueIndex'
import { vsCurrentOf } from '../shared/vsCurrent'
import { vsRosterData, vsRosterDefinitions } from '../shared/vsDataLegality'
import { vsProfilesIndex } from '../shared/vsDataProfiles'
import { bookOf, categories } from './catalogue.fixtures'
import { compileCanonicalCatalogue } from './canonicalCatalogue'
import { compiledGlobalSearchIndex } from './globalSearch'
import { referenceDatasheetBySlug, referenceFactionDatasheets } from './referenceCatalogue'

// A datasheet page in the current rules version reads who a unit joins, who joins it, and what a transport carries from
// its VS Data unit, as its book names it. Here the Priest and the Rhino are named only under their book's own key, as a
// datasheet several books share is, which the indexes keyed by the catalogue's datasheets alone leave out. Keyed
// without a book, the Priest names another army's Priest, whose record leads Gunners, a unit no rules version fields.
const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
const rhinoCapacity = { loads: [[{ limit: 12, count: 'models' as const, selectors: ['INFANTRY'] }]] }
const SQUAD_STATS = { movement: 6, toughness: 4, save: 3, wounds: 1, leadership: 7, objectiveControl: 2 }
const RHINO_STATS = { movement: 12, toughness: 9, save: 3, wounds: 10, leadership: 6, objectiveControl: 2 }
const BOLTER = { range: 24, attacks: 2, skill: 3, strength: 4, armourPenetration: 0, damage: 1, keywords: ['Rapid Fire 1'] }
const FLAMER = { range: 12, attacks: 'D6', skill: null, strength: 4, armourPenetration: 0, damage: 1, keywords: ['Torrent'] }
const unitNames = (id: string) =>
  ({ priest: 'Priest', squad: 'Squad', 'old-rhino': 'Rhino [Legends]', rhino: 'Rhino', gunners: 'Gunners', command: 'Command HQ' })[id]
const vsRoster = vsRosterData(
  {
    release: 'test',
    rulesVersion: { edition: '11th', update: 'MFM 1.6' },
    unavailable: ['other.gunners'],
    points: [],
    definitions: {
      faction: { host: record('Host', {}), other: record('Other', {}) },
      unit: {
        'host.priest': record('Priest', { faction: 'host', keywords: ['CHARACTER', 'INFANTRY'], sizes: [1] }),
        'host.squad': record('Squad', { faction: 'host', keywords: ['INFANTRY', 'HOST'], factionKeywords: ['HOST'], sizes: [10] }),
        'host.rhino': record('Rhino', {
          faction: 'host',
          keywords: ['VEHICLE', 'TRANSPORT'],
          sizes: [1],
          abilities: ['host.rhino.transport'],
        }),
        'host.command': record('Command HQ', {
          faction: 'host',
          keywords: ['INFANTRY', 'HOST', 'COMMAND HQ'],
          factionKeywords: ['HOST'],
          sizes: [2],
        }),
        'other.priest': record('Priest', { faction: 'other', keywords: ['CHARACTER', 'INFANTRY'], sizes: [1] }),
        'other.gunners': record('Gunners', { faction: 'other', keywords: ['INFANTRY'], sizes: [5] }),
      },
      model: {
        'host.priest.model': record('Priest', { unit: 'host.priest', min: 1, max: 1, wargear: {} }),
        'host.squad.model': record('Trooper', {
          unit: 'host.squad',
          min: 10,
          max: 10,
          wargear: { 'host.bolter': 1 },
          keywords: ['GRENADES'],
        }),
        'host.rhino.model': record('Rhino', { unit: 'host.rhino', min: 1, max: 1, wargear: {} }),
        'host.command.commander': record('Commander', {
          unit: 'host.command',
          min: 1,
          max: 1,
          wargear: {},
          keywords: ['CHARACTER', 'GRENADES'],
        }),
        'host.command.guard': record('Guardsman', { unit: 'host.command', min: 1, max: 1, wargear: {}, keywords: ['GRENADES'] }),
      },
      wargear: { 'host.bolter': record('Bolter', {}), 'host.flamer': record('Flamer', {}) },
      'roster-option': {
        'host.squad.special': record('Special weapon', {
          unit: 'host.squad',
          carrier: 'host.squad.model',
          per: 'carrier',
          uniform: true,
          choose: { min: 0, max: 1 },
          choices: ['host.flamer'],
          replaces: { 'host.bolter': 1 },
          caps: [{ choices: ['host.flamer'], max: 2, per: { models: 5 }, bySize: [{ size: 10, max: 1 }] }],
        }),
      },
      attachment: {
        'host.priest': { name: 'Priest', data: { unit: 'host.priest', leads: ['host.squad'] } },
        'other.priest': { name: 'Priest', data: { unit: 'other.priest', leads: ['other.gunners'] } },
      },
      'transport-profile': { 'host.rhino': record('Rhino', { unit: 'host.rhino', capacity: rhinoCapacity }) },
      'unit-profile': {
        'host.squad': record('Squad', { unit: 'host.squad', ...SQUAD_STATS, invulnerableSave: { roll: 5, against: 'ranged' } }),
        // VS Data writes some names with a non-breaking hyphen, as Caladius Grav‑Tank; the page prints a plain one.
        'host.rhino': record('Grav\u2011Rhino', { unit: 'host.rhino', ...RHINO_STATS }),
        // VS Data records no Toughness for the Command HQ, so its page prints the catalogue's line, which has one.
        'host.command': record('Command HQ', {
          unit: 'host.command',
          ...SQUAD_STATS,
          toughness: undefined,
          gaps: [{ field: 'toughness', reason: 'not printed' }],
        }),
      },
      // Record IDs sort the Flamer before the Bolter; the page prints them by name.
      'weapon-profile': {
        'host.squad.a': record('Flamer', { unit: 'host.squad', wargear: 'host.flamer', ...FLAMER }),
        'host.squad.b': record('Bolter', { unit: 'host.squad', wargear: 'host.bolter', ...BOLTER }),
      },
    },
  },
  {
    books: { cat: 'host' },
    detachments: {},
    units: {
      'cat/priest': 'host.priest',
      priest: 'other.priest',
      squad: 'host.squad',
      // The map joins the Legends Rhino to its current namesake, whose lines and keywords are not its own.
      'old-rhino': 'host.rhino',
      'cat/rhino': 'host.rhino',
      gunners: 'other.gunners',
      command: 'host.command',
    },
    enhancements: {},
  },
  null,
  unitNames,
)
const vsUnits = {
  'cat/priest': 'host.priest',
  squad: 'host.squad',
  'old-rhino': 'host.rhino',
  'cat/rhino': 'host.rhino',
  command: 'host.command',
}
// BSData prints a transport's Capacity as rules text, which reaches agents only as a token.
const capacityProfile = (id: string) => ({
  id: `${id}-transport`,
  name: id,
  typeName: 'Transport',
  characteristics: [{ name: 'Capacity', $text: textToken({ file: '0123abcd', transform: 'prose', hash: '0123456789abcdef' }) }],
})
// BSData's own lines for the Squad, which its page prints VS Data's in place of.
const bsdataSquadProfiles = [
  {
    id: 'squad-unit',
    name: 'Trooper',
    typeName: 'Unit',
    characteristics: [
      { name: 'M', $text: '5"' },
      { name: 'T', $text: '3' },
    ],
  },
  { id: 'squad-boltgun', name: 'Boltgun', typeName: 'Ranged Weapons', characteristics: [{ name: 'Range', $text: '24"' }] },
]
const unitLine = (id: string, name: string, movement: string, toughness: string) => ({
  id,
  name,
  typeName: 'Unit',
  characteristics: [
    { name: 'M', $text: movement },
    { name: 'T', $text: toughness },
  ],
})
const book = bookOf({
  selectionEntries: [
    { id: 'priest', name: 'Priest', type: 'model', categoryLinks: categories('Character') },
    { id: 'squad', name: 'Squad', type: 'unit', profiles: [capacityProfile('squad'), ...bsdataSquadProfiles] },
    { id: 'rhino', name: 'Rhino', type: 'model', profiles: [capacityProfile('rhino')] },
    { id: 'gunners', name: 'Gunners', type: 'unit' },
    { id: 'command', name: 'Command HQ', type: 'unit', profiles: [unitLine('command-unit', 'Commander', '6"', '3')] },
    { id: 'old-rhino', name: 'Rhino [Legends]', type: 'model', profiles: [unitLine('old-rhino-unit', 'Rhino', '10"', '8')] },
  ],
})
const loaded = {
  ...book,
  attachments: vsRoster.attachments,
  // The Rhino's Transport ability, by the name VS Data gives it; no card joins any datasheet here.
  vsRoster: { ...vsRoster, abilities: { records: {}, names: { 'host.rhino.transport': 'Transport' } } },
  vs: vsCurrentOf(vsRoster, 'mfm-1-7'),
  vsProfiles: vsProfilesIndex(vsRosterDefinitions(vsRoster), vsUnits, null, [], unitNames),
} as unknown as LoadedCatalogue

describe("a datasheet page's attachments and transport, read by the VS Data unit its book names", () => {
  it("tells agents what a transport carries from VS Data, and leaves out a Capacity it can't fill", () => {
    const sheets = compileCanonicalCatalogue(loaded, {}).datasheets
    const read = (id: string) => {
      const sheet = sheets.find((candidate) => candidate.id === id)
      return {
        transport: sheet?.transport,
        capacity: sheet?.profiles.filter(({ kind }) => kind === 'transport').map(({ values }) => values),
      }
    }
    expect(read('rhino')).toEqual({
      transport: 'Carries 12 INFANTRY models.',
      capacity: [[{ name: 'Capacity', value: 'Carries 12 INFANTRY models.', kind: 'other' }]],
    })
    expect(read('squad')).toEqual({ transport: null, capacity: [] })
  })

  it('says a transport prints its Transport rule by its VS Data unit, with no card', () => {
    const sheets = compileCanonicalCatalogue(loaded, {}).datasheets
    const printsRule = (id: string) => sheets.find((candidate) => candidate.id === id)?.transportRule
    expect([printsRule('rhino'), printsRule('squad')]).toEqual([true, false])
  })

  it("prints its VS Data unit's keywords and its models', faction keywords marked and those only some models hold apart", () => {
    const sheets = compileCanonicalCatalogue(loaded, {}).datasheets
    const read = (id: string) => {
      const sheet = sheets.find((candidate) => candidate.id === id)
      return [sheet?.name, sheet?.keywords, sheet?.modelKeywords, sheet?.provenance.fields.keywords.sources]
    }
    // Every Trooper holds GRENADES, so it is the Squad's; only the Commander holds CHARACTER. COMMAND HQ, the keyword
    // naming the datasheet, prints as the page's name, keeping its acronym.
    expect(read('squad')).toEqual(['Squad', ['Faction: Host', 'Grenades', 'Infantry'], undefined, ['summaries']])
    expect(read('command')).toEqual([
      'Command HQ',
      ['Character', 'Command HQ', 'Faction: Host', 'Grenades', 'Infantry'],
      [{ models: ['Commander'], keywords: ['Character'] }],
      ['summaries'],
    ])
  })

  it('finds, lists and serves a sheet by the keywords its page prints', async () => {
    const keywords = ['Character', 'Command HQ', 'Faction: Host', 'Grenades', 'Infantry']
    const searched = compiledGlobalSearchIndex(loaded, null).datasheets.find(({ result }) => result.id === 'datasheet:cat:command')
    const listed = await referenceFactionDatasheets(loaded, { catalogueId: 'cat', query: 'grenades' })
    const served = referenceDatasheetBySlug(
      { canonicalCatalogue: () => null, catalogue: () => loaded, rules: () => null },
      { catalogueId: 'cat', slug: 'command-hq' },
    )
    expect(searched?.fields.keywords).toEqual(keywords)
    expect(listed.map(({ id }) => id)).toEqual(expect.arrayContaining(['command', 'squad']))
    expect(listed.find(({ id }) => id === 'command')?.keywords).toEqual(keywords)
    expect([served?.keywords, served?.modelKeywords]).toEqual([keywords, [{ models: ['Commander'], keywords: ['Character'] }]])
  })

  it("prints its VS Data unit's stat and weapon lines, keeping a Transport's capacity", () => {
    const sheets = compileCanonicalCatalogue(loaded, {}).datasheets
    const read = (id: string) => {
      const sheet = sheets.find((candidate) => candidate.id === id)
      return {
        profiles: sheet?.profiles.map(({ name, type, values }) => [
          type,
          name,
          values.map((value) => `${value.name} ${value.value}`).join(', '),
        ]),
        source: sheet?.provenance.fields.profiles,
      }
    }
    // A save against ranged attacks alone prints as the catalogue prints one, in the Unit profile's InSv column.
    expect(read('squad')).toEqual({
      profiles: [
        ['Unit', 'Squad', 'M 6", T 4, Sv 3+, W 1, LD 7+, OC 2, InSv 5+ (Ranged)'],
        ['Ranged Weapons', 'Bolter', 'Range 24", A 2, BS 3+, S 4, AP 0, D 1, Keywords Rapid Fire 1'],
        ['Ranged Weapons', 'Flamer', 'Range 12", A D6, BS N/A, S 4, AP 0, D 1, Keywords Torrent'],
      ],
      source: { sources: ['summaries'], strategy: 'single-source' },
    })
    expect(read('rhino')).toEqual({
      profiles: [
        ['Unit', 'Grav-Rhino', 'M 12", T 9, Sv 3+, W 10, LD 6+, OC 2'],
        ['Transport', 'rhino', 'Capacity Carries 12 INFANTRY models.'],
      ],
      source: { sources: ['definitions', 'summaries'], strategy: 'merged' },
    })
  })

  it("keeps the catalogue's lines where VS Data lacks one's characteristic, or the unit is a Legends sheet's namesake", () => {
    const sheets = compileCanonicalCatalogue(loaded, {}).datasheets
    const read = (id: string) => {
      const sheet = sheets.find((candidate) => candidate.id === id)
      return [
        sheet?.profiles.map(({ name, values }) => [name, values.map((value) => `${value.name} ${value.value}`).join(', ')]),
        sheet?.keywords,
      ]
    }
    expect(read('command')[0]).toEqual([['Commander', 'M 6", T 3']])
    expect(read('old-rhino')).toEqual([[['Rhino', 'M 10", T 8']], []])
  })

  it('finds and serves a sheet by the weapons its page prints', () => {
    const searched = compiledGlobalSearchIndex(loaded, null).datasheets.find(({ result }) => result.id === 'datasheet:cat:squad')
    const served = referenceDatasheetBySlug(
      { canonicalCatalogue: () => null, catalogue: () => loaded, rules: () => null },
      { catalogueId: 'cat', slug: 'squad' },
    )
    expect([searched?.fields.weapons, searched?.fields.weaponKeywords]).toEqual([
      ['Bolter', 'Flamer'],
      ['Rapid Fire 1', 'Torrent'],
    ])
    expect(served?.profiles.filter(({ type }) => type !== 'Transport').map(({ name }) => name)).toEqual(['Squad', 'Bolter', 'Flamer'])
  })

  it('tells agents each wargear option with every limit VS Data puts on it', () => {
    const sheets = compileCanonicalCatalogue(loaded, {}).datasheets
    const options = (id: string) => sheets.find((candidate) => candidate.id === id)?.wargearOptions
    expect(options('squad')).toEqual([
      'Each Trooper can take Flamer in place of Bolter. At most 2 Flamer for every 5 models (1 in a unit of 10 models). Every Trooper takes it, or none does.',
    ])
    expect(options('rhino')).toEqual([])
  })
})
