import { describe, expect, it } from 'vitest'
import { vsTransport } from '../core/transport'
import { textToken } from '../core/sourceText'
import { datasheetIn } from '../shared/catalogue'
import type { LoadedCatalogue } from '../shared/catalogueIndex'
import { vsCurrentOf } from '../shared/vsCurrent'
import { vsRosterData } from '../shared/vsDataLegality'
import { bookOf, categories, shelfOf } from './catalogue.fixtures'
import { compileCanonicalCatalogue } from './canonicalCatalogue'
import { compiledGlobalSearchIndex } from './globalSearch'
import { referenceDatasheetBySlug, referenceFactionDatasheets } from './referenceCatalogue'

// A datasheet page in the current rules version reads who a unit joins, who joins it, and what a transport carries from
// its VS Data unit, as its book names it. Here the Priest and the Rhino are named only under their book's own key, as a
// datasheet several books share is, which the indexes keyed by the catalogue's datasheets alone leave out. Keyed
// without a book, the Priest names another army's Priest, whose record leads Gunners, a unit no rules version fields.
const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
const rhinoCapacity = { loads: [[{ limit: 12, count: 'models' as const, selectors: ['INFANTRY'] }]] }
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
        'host.rhino': record('Rhino', { faction: 'host', keywords: ['VEHICLE', 'TRANSPORT'], sizes: [1] }),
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
    },
  },
  {
    books: { cat: 'host' },
    detachments: {},
    units: {
      'cat/priest': 'host.priest',
      priest: 'other.priest',
      squad: 'host.squad',
      'cat/rhino': 'host.rhino',
      gunners: 'other.gunners',
      command: 'host.command',
    },
    enhancements: {},
  },
  null,
  (id) => ({ priest: 'Priest', squad: 'Squad', rhino: 'Rhino', gunners: 'Gunners', command: 'Command HQ' })[id],
)
// BSData prints a transport's Capacity as rules text, which reaches agents only as a token.
const capacityProfile = (id: string) => ({
  id: `${id}-transport`,
  name: id,
  typeName: 'Transport',
  characteristics: [{ name: 'Capacity', $text: textToken({ file: '0123abcd', transform: 'prose', hash: '0123456789abcdef' }) }],
})
const book = bookOf({
  selectionEntries: [
    { id: 'priest', name: 'Priest', type: 'model', categoryLinks: categories('Character') },
    { id: 'squad', name: 'Squad', type: 'unit', profiles: [capacityProfile('squad')] },
    { id: 'rhino', name: 'Rhino', type: 'model', profiles: [capacityProfile('rhino')] },
    { id: 'gunners', name: 'Gunners', type: 'unit' },
    { id: 'command', name: 'Command HQ', type: 'unit' },
  ],
})
const loaded = {
  ...book,
  index: { ...book.index, attachments: vsRoster.attachments, attachmentHosts: vsRoster.attachmentHosts },
  vsRoster,
  vs: vsCurrentOf(vsRoster, 'mfm-1-7'),
} as unknown as LoadedCatalogue

describe("a datasheet page's attachments and transport, read by the VS Data unit its book names", () => {
  it('names the bodyguard a Leader leads', () => {
    expect(datasheetIn(loaded, 'cat', 'priest')?.attachments.map(({ kind, name, entryId }) => [kind, name, entryId])).toEqual([
      ['leader', 'Squad', 'squad'],
    ])
  })

  it("keeps no host only another book's record names", () => {
    expect(datasheetIn(loaded, 'cat', 'priest')?.attachments.map(({ name }) => name)).not.toContain('Gunners')
  })

  it("names the Leader on its bodyguard's page", () => {
    expect(datasheetIn(loaded, 'cat', 'squad')?.leaders.map(({ name, entryId }) => [name, entryId])).toEqual([['Priest', 'priest']])
  })

  it("shows a transport's capacity", () => {
    expect(datasheetIn(loaded, 'cat', 'rhino')?.transportCapacity).toEqual(vsTransport(rhinoCapacity))
  })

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

  it('tells agents each wargear option with every limit VS Data puts on it', () => {
    const sheets = compileCanonicalCatalogue(loaded, {}).datasheets
    const options = (id: string) => sheets.find((candidate) => candidate.id === id)?.wargearOptions
    expect(options('squad')).toEqual([
      'Each Trooper can take Flamer in place of Bolter. At most 2 Flamer for every 5 models (1 in a unit of 10 models). Every Trooper takes it, or none does.',
    ])
    expect(options('rhino')).toEqual([])
  })
})

describe('the hosts and joining units a page names beside the catalogue', () => {
  // A Captain whose Leader text names VETERANS, a Legends datasheet its VS Data record leaves out, TACTICALS, a
  // datasheet VS Data has no unit for, and BATTLELINE IMPERIUM INFANTRY, a keyword, beside the Squad its record names; a
  // Priest the book holds twice, its own datasheet and another faction book's it links, both its unit; and two
  // Acolytes, the book's own and another book's, which share a name but are different VS Data units.
  const hostsRoster = vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'MFM 1.6' },
      unavailable: [],
      points: [],
      definitions: {
        faction: { host: record('Host', {}) },
        unit: {
          'host.captain': record('Captain', { faction: 'host', keywords: ['CHARACTER', 'INFANTRY'], sizes: [1] }),
          'host.priest': record('Priest', { faction: 'host', keywords: ['CHARACTER', 'INFANTRY'], sizes: [1] }),
          'host.squad': record('Squad', { faction: 'host', keywords: ['INFANTRY'], sizes: [10] }),
          'host.veterans': record('Veterans', { faction: 'host', keywords: ['INFANTRY'], sizes: [5], legends: true }),
          'host.acolyte': record('Acolyte', { faction: 'host', keywords: ['CHARACTER', 'INFANTRY'], sizes: [1] }),
          'host.other-acolyte': record('Acolyte', { faction: 'host', keywords: ['CHARACTER', 'INFANTRY'], sizes: [1] }),
        },
        attachment: {
          'host.captain': { name: 'Captain', data: { unit: 'host.captain', leads: ['host.squad'] } },
          'host.priest': { name: 'Priest', data: { unit: 'host.priest', leads: ['host.squad'] } },
          'host.acolyte': { name: 'Acolyte', data: { unit: 'host.acolyte', leads: ['host.squad'] } },
          'host.other-acolyte': { name: 'Acolyte', data: { unit: 'host.other-acolyte', leads: ['host.squad'] } },
        },
      },
    },
    {
      books: { cat: 'host', 'cat-1': 'host' },
      detachments: {},
      units: {
        captain: 'host.captain',
        'cat/priest': 'host.priest',
        'cat/other-priest': 'host.priest',
        squad: 'host.squad',
        veterans: 'host.veterans',
        'cat/acolyte': 'host.acolyte',
        'cat/other-acolyte': 'host.other-acolyte',
      },
      enhancements: {},
    },
    null,
    (id) =>
      ({
        captain: 'Captain',
        priest: 'Priest',
        'other-priest': 'Priest',
        squad: 'Squad',
        veterans: 'Veterans [Legends]',
        acolyte: 'Acolyte',
        'other-acolyte': 'Acolyte',
      })[id],
  )
  const shelf = shelfOf(
    {
      selectionEntries: [
        {
          id: 'captain',
          name: 'Captain',
          type: 'model',
          categoryLinks: categories('Character'),
          profiles: [
            {
              id: 'captain-leader',
              name: 'Leader',
              characteristics: [
                {
                  name: 'Description',
                  $text: 'This model can be attached to the following units:\n■ VETERANS\n■ TACTICALS\n■ BATTLELINE IMPERIUM INFANTRY',
                },
              ],
            },
          ],
        },
        { id: 'priest', name: 'Priest', type: 'model', categoryLinks: categories('Character') },
        { id: 'acolyte', name: 'Acolyte', type: 'model', categoryLinks: categories('Character') },
        { id: 'squad', name: 'Squad', type: 'unit' },
        { id: 'veterans', name: 'Veterans [Legends]', type: 'unit' },
        { id: 'tacticals', name: 'Tacticals', type: 'unit' },
      ],
      catalogueLinks: [{ targetId: 'cat-1', importRootEntries: true }],
    },
    {
      selectionEntries: [
        { id: 'other-priest', name: 'Priest', type: 'model', categoryLinks: categories('Character') },
        { id: 'other-acolyte', name: 'Acolyte', type: 'model', categoryLinks: categories('Character') },
      ],
    },
  )
  const hostsLoaded = {
    ...shelf,
    index: { ...shelf.index, attachments: hostsRoster.attachments, attachmentHosts: hostsRoster.attachmentHosts },
    vsRoster: hostsRoster,
    vs: vsCurrentOf(hostsRoster, 'mfm-1-7'),
  } as unknown as LoadedCatalogue

  it("drops the hosts the catalogue names where the unit's complete VS Data record leaves them out, as its list does", () => {
    // VETERANS names the Veterans [Legends] datasheet, a unit VS Data defines, and TACTICALS one it has no unit for: the
    // Captain's record decides both. A list admits any host holding the keyword, so the page keeps it.
    expect(datasheetIn(hostsLoaded, 'cat', 'captain')?.attachments.map(({ name }) => name)).toEqual([
      'BATTLELINE IMPERIUM INFANTRY units',
      'Squad',
    ])
  })

  it("names a joining unit once, as the book's own datasheet, beside another book's of that name", () => {
    expect(
      datasheetIn(hostsLoaded, 'cat', 'squad')
        ?.leaders.filter(({ name }) => name === 'Priest')
        .map(({ entryId }) => entryId),
    ).toEqual(['priest'])
  })

  it("names both joining units that share a name but are different VS Data units, the book's own and another book's", () => {
    expect(
      datasheetIn(hostsLoaded, 'cat', 'squad')
        ?.leaders.filter(({ name }) => name === 'Acolyte')
        .map(({ entryId }) => entryId)
        .toSorted(),
    ).toEqual(['acolyte', 'other-acolyte'])
  })
})
