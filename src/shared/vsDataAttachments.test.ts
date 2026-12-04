import { describe, expect, it } from 'vitest'
import { attachmentErrors } from '../core/attach'
import { buildIndex, type CatalogueFile } from '../core/catalogue'
import { vsDataDefinitions } from '../core/vsDataConstruction'
import { vsAttachmentsIndex, vsTransportsIndex } from './vsDataAttachments'
import { vsRosterData } from './vsDataLegality'

const system: CatalogueFile = { gameSystem: { id: 'gs', name: 'Test', costTypes: [{ id: 'pts', name: 'pts' }] } }
const record = (name: string, data: Record<string, unknown>) => ({ name, data })
const unit = (name: string) => record(name, { faction: 'test', keywords: [], sizes: [1] })
const linksOf = (...[definitions, ids, edition, nameOf]: Parameters<typeof vsAttachmentsIndex>) => ({
  attachments: vsAttachmentsIndex(definitions, ids, edition, nameOf),
  transports: vsTransportsIndex(definitions, ids.units, edition),
})

const links = linksOf(
  vsDataDefinitions({
    release: 'test',
    rulesVersion: { edition: '11th', update: 'MFM 1.6' },
    unavailable: [],
    points: [],
    definitions: {
      unit: {
        'test.lord': unit('Lord'),
        'test.chosen': unit('Chosen'),
        'test.raiders': unit('Raiders'),
        'test.rhino': unit('Rhino'),
        'test.sorcerer': unit('Sorcerer'),
        'test.judiciar': unit('Judiciar'),
        'test.chaplain': unit('Chaplain'),
        'test.commissar': unit('Commissar'),
      },
      attachment: {
        'test.lord': record('Lord', {
          unit: 'test.lord',
          leads: ['test.chosen', 'test.raiders'],
          conditional: [{ role: 'leads', units: ['test.chosen'], when: { detachment: 'test.zealots' }, shared: 'KHORNE' }],
        }),
        'test.sorcerer': record('Sorcerer', {
          unit: 'test.sorcerer',
          conditional: [{ role: 'leads', units: ['test.chosen'], when: { faction: 'test' } }],
        }),
        'test.judiciar': record('Judiciar', { unit: 'test.judiciar', leads: ['test.chosen'], supports: ['test.raiders'] }),
        'test.chaplain': record('Chaplain', {
          unit: 'test.chaplain',
          leads: ['test.chosen'],
          gaps: [{ field: 'leads', reason: 'no-target' }],
        }),
        'test.commissar': record('Commissar', {
          unit: 'test.commissar',
          leads: ['test.chosen'],
          gaps: [{ field: 'withAnotherLeader', reason: 'no-target' }],
        }),
      },
      'transport-profile': {
        'test.rhino': record('Rhino', {
          unit: 'test.rhino',
          capacity: { loads: [[{ limit: 12, count: 'models', selectors: ['INFANTRY'] }]] },
        }),
      },
    },
  }),
  {
    units: {
      lord: 'test.lord',
      chosen: 'test.chosen',
      'chosen-link': 'test.chosen',
      rhino: 'test.rhino',
      sorcerer: 'test.sorcerer',
      judiciar: 'test.judiciar',
      chaplain: 'test.chaplain',
      commissar: 'test.commissar',
    },
    detachments: { zealots: 'test.zealots' },
  },
  null,
  (entryId) => ({ chosen: 'Chosen Squad', 'chosen-link': 'Chosen', lord: 'Lord', rhino: 'Rhino' })[entryId],
)

describe('VS Data attachments joined to the catalogue', () => {
  it('names a host as each catalogue datasheet of its unit is named, leaving out one none stands for', () => {
    expect(links.attachments.lord?.targets).toEqual(['Chosen Squad', 'Chosen'])
  })

  it("reads a condition's Detachment as the catalogue's", () => {
    expect(links.attachments.lord?.conditional?.[0]?.requires).toEqual([['zealots']])
  })

  it('leaves the catalogue a host only a condition no list can meet names', () => {
    expect(links.attachments.sorcerer).toBeUndefined()
  })

  it('leaves the catalogue a record that both leads and supports', () => {
    expect(links.attachments.judiciar).toBeUndefined()
  })

  it("keeps the catalogue's other hosts for a role VS Data could not type every host of", () => {
    expect(links.attachments.chaplain?.catalogueHosts).toBe(true)
  })

  it("keeps the catalogue's second Leaders for a joiner VS Data could not type who it leads beside", () => {
    expect(links.attachments.commissar?.catalogueRaises).toBe(true)
  })

  it('reads a transport capacity as a printed rule is read', () => {
    expect(links.transports.rhino?.main).toEqual({ capacity: 12, carries: 'INFANTRY' })
  })
})

describe("VS Data's hosts that depend on a Leader's own wargear", () => {
  const gated = linksOf(
    vsDataDefinitions({
      release: 'test',
      rulesVersion: { edition: '11th', update: 'MFM 1.6' },
      unavailable: [],
      points: [],
      definitions: {
        unit: { 'test.champion': unit('Champion'), 'test.strike': unit('Strike Squad'), 'test.paladins': unit('Paladin Squad') },
        wargear: { 'test.champion.armour': record('Terminator Armour', {}) },
        attachment: {
          'test.champion': record('Champion', {
            unit: 'test.champion',
            conditional: [
              { role: 'leads', units: ['test.strike'], when: { withoutWargear: ['test.champion.armour'] } },
              { role: 'leads', units: ['test.paladins'], when: { withWargear: ['test.champion.armour'] } },
            ],
          }),
        },
      },
    }),
    { units: { champion: 'test.champion', strike: 'test.strike', paladins: 'test.paladins' }, detachments: {} },
    null,
    (entryId) => ({ strike: 'Strike Squad', paladins: 'Paladin Squad' })[entryId],
  )

  it('reads the wargear a host needs or excludes by the names the catalogue gives it', () => {
    expect(gated.attachments.champion?.conditional).toEqual([
      { kind: 'leader', targets: ['Strike Squad'], withoutWargear: ['Terminator Armour'] },
      { kind: 'leader', targets: ['Paladin Squad'], wargear: ['Terminator Armour'] },
    ])
  })
})

describe("VS Data's attachment rules joined to the catalogue", () => {
  const keyed = (name: string, keywords: string[]) => record(name, { faction: 'test', keywords, sizes: [1] })
  const rules = linksOf(
    vsDataDefinitions({
      release: 'test',
      rulesVersion: { edition: '11th', update: 'MFM 1.6' },
      unavailable: [],
      points: [],
      definitions: {
        unit: {
          'test.captain': keyed('Captain', ['CHARACTER']),
          'test.ancient': keyed('Ancient', ['INFANTRY']),
          'test.intercessors': keyed('Intercessors', []),
          'test.crusaders': keyed('Crusaders', []),
          'test.servitors': keyed('Servitors', []),
          'test.shocks': keyed('Shock Troops', []),
          'test.veterans': keyed('Veterans', []),
          'test.escort': keyed('Escort', []),
          'test.inquisitor': keyed('Inquisitor', ['CHARACTER']),
          'test.rangers': keyed('Rangers', ['BATTLELINE']),
          'test.hastarii': keyed('Hastarii', []),
          'test.chaplain': keyed('Chaplain', ['BATTLELINE']),
          'test.ogryns': keyed('Ogryns', []),
          'test.command': keyed('Command Squad', ['COMMAND SQUAD']),
        },
        model: {
          'test.chaplain.chaplain': record('Chaplain', { unit: 'test.chaplain', min: 1, max: 1, wargear: {}, keywords: ['CHARACTER'] }),
        },
        attachment: {
          'test.captain': record('Captain', { unit: 'test.captain', leads: ['test.intercessors'] }),
          'test.ancient': record('Ancient', { unit: 'test.ancient', leads: ['test.intercessors'] }),
          'test.crusaders': record('Crusaders', {
            unit: 'test.crusaders',
            insteadOf: [{ units: ['test.intercessors'], role: 'leads', keywords: ['CHARACTER'] }],
          }),
          'test.servitors': record('Servitors', { unit: 'test.servitors', joins: [{ ledBy: ['TECHMARINE'], exclusive: ['SERVITORS'] }] }),
          'test.veterans': record('Veterans', {
            unit: 'test.veterans',
            insteadOf: [{ units: ['test.crusaders'], role: 'leads', keywords: ['CHARACTER'] }],
          }),
          'test.escort': record('Escort', { unit: 'test.escort', insteadOf: [{ units: ['test.intercessors'], role: 'supports' }] }),
          'test.inquisitor': record('Inquisitor', {
            unit: 'test.inquisitor',
            conditional: [{ role: 'leads', keywords: ['BATTLELINE'], excludedKeywords: ['CHARACTER'] }],
          }),
          'test.hastarii': record('Hastarii', {
            unit: 'test.hastarii',
            insteadOf: [{ units: ['test.rangers'], role: 'leads', keywords: ['CHARACTER'] }],
          }),
          'test.ogryns': record('Ogryns', { unit: 'test.ogryns', joins: [{ keywords: ['COMMAND SQUAD'], required: true }] }),
          'test.shocks': record('Shock Troops', {
            unit: 'test.shocks',
            capacity: { leads: 2, limits: [{ keywords: ['COMMAND SQUAD'], max: 1 }] },
          }),
        },
      },
    }),
    {
      units: {
        captain: 'test.captain',
        ancient: 'test.ancient',
        intercessors: 'test.intercessors',
        crusaders: 'test.crusaders',
        servitors: 'test.servitors',
        shocks: 'test.shocks',
        veterans: 'test.veterans',
        escort: 'test.escort',
        inquisitor: 'test.inquisitor',
        rangers: 'test.rangers',
        hastarii: 'test.hastarii',
        chaplain: 'test.chaplain',
        ogryns: 'test.ogryns',
        command: 'test.command',
      },
      detachments: {},
    },
    null,
    (entryId) =>
      ({
        captain: 'Captain',
        ancient: 'Ancient',
        intercessors: 'Intercessors',
        crusaders: 'Crusaders',
        servitors: 'Servitors',
        shocks: 'Shock Troops',
        veterans: 'Veterans',
        escort: 'Escort',
        inquisitor: 'Inquisitor',
        rangers: 'Rangers',
        hastarii: 'Hastarii',
        chaplain: 'Chaplain',
        ogryns: 'Ogryns',
        command: 'Command Squad',
      })[entryId],
  )

  it('lets a unit join a bodyguard that stands in for one of its hosts', () => {
    expect(rules.attachments.captain?.targets).toContain('Crusaders')
  })

  it('keeps a stand-in from a unit without the keyword it asks for', () => {
    expect(rules.attachments.ancient?.targets).toEqual(['Intercessors'])
  })

  it('reads a join of any unit a leader of its leads', () => {
    expect(rules.attachments.servitors?.joins).toEqual([{ anyHost: true, ledBy: ['TECHMARINE'], exclusive: ['SERVITORS'] }])
  })

  it('follows a stand-in for a stand-in', () => {
    expect(rules.attachments.captain?.targets).toContain('Veterans')
  })

  it('keeps a stand-in for another role from a leader', () => {
    expect(rules.attachments.captain?.targets).not.toContain('Escort')
  })

  it('lets a unit join a stand-in for a host it takes by keyword', () => {
    expect(rules.attachments.inquisitor?.conditional?.[0]?.targets).toContain('Hastarii')
  })

  it('leaves out a unit one of whose models holds a keyword the condition excludes', () => {
    expect(rules.attachments.inquisitor?.conditional?.[0]?.targets).not.toContain('Chaplain')
  })

  // VS Data's documentation: a `required` join with nothing to join leaves the unit out of the battle and the roster legal, unchecked.
  it('lets a unit whose join VS Data marks required stand alone', () => {
    const index = {
      ...buildIndex(
        [
          system,
          { catalogue: { id: 'cat', name: 'Test', sharedSelectionEntries: [{ id: 'ogryns', name: 'Ogryns', type: 'unit' } as const] } },
        ],
        'test',
      ),
      attachments: rules.attachments,
    }
    expect(attachmentErrors([{ entryId: 'ogryns' }], index)).toEqual([])
  })

  it("names the units holding a join's keywords as its hosts", () => {
    expect(rules.attachments.ogryns?.joins?.[0]?.targets).toEqual(['Command Squad'])
  })

  it("names the units holding a condition's keywords as its hosts, whatever keywords the catalogue gives them", () => {
    expect(rules.attachments.inquisitor?.conditional?.[0]?.targets).toContain('Rangers')
  })
})

describe("an earlier rules version's attachments", () => {
  const names: Record<string, string> = { captain: 'Captain', intercessors: 'Intercessor Squad' }
  const roster = vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'MFM 1.4' },
      unavailable: [],
      points: [],
      definitions: {
        faction: { test: { name: 'Test', data: { formatVersion: 2 } } },
        unit: { 'test.captain': unit('Captain'), 'test.intercessors': unit('Intercessor Squad') },
        attachment: { 'test.captain': record('Captain', { unit: 'test.captain', leads: ['test.intercessors'] }) },
      },
    },
    { books: {}, detachments: {}, units: { 'old~captain': 'test.captain', 'old~intercessors': 'test.intercessors' }, enhancements: {} },
    'old',
    (id) => names[id],
  )

  it('reads them from the roster definitions it was built from', () => {
    expect(roster.attachments.captain?.targets).toEqual(['Intercessor Squad'])
  })
})

it('reads the attachment record of a unit VS Data has no roster definition of yet', () => {
  const { attachments } = linksOf(
    vsDataDefinitions({
      release: 'test',
      rulesVersion: { edition: '11th', update: 'MFM 1.6' },
      unavailable: [],
      points: [],
      definitions: {
        faction: { test: record('Test', {}) },
        unit: { 'test.warriors': unit('Warriors') },
        attachment: { 'test.scientist': record('Scientist', { unit: 'test.scientist', leads: ['test.warriors'] }) },
      },
    }),
    { units: { scientist: 'test.scientist', warriors: 'test.warriors' }, detachments: {} },
    null,
    (entryId) => ({ scientist: 'Scientist', warriors: 'Warriors' })[entryId],
  )
  expect(attachments.scientist?.targets).toEqual(['Warriors'])
})
