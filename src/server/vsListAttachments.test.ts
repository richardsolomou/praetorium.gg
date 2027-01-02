import { describe, expect, it } from 'vitest'
import type { FormatRuleId } from '../core/battleFormat'
import type { RosterPick } from '../core/roster'
import { blockingErrors } from '../core/rosterLegality'
import { vsTransport } from '../core/transport'
import type { LoadedCatalogue } from '../shared/catalogueIndex'
import { calculateRosterExportPrice, calculateRosterPrice } from '../shared/pricing'
import { sealedTextFacts } from '../shared/rosterExport'
import { rosterLoadoutDatasheets } from '../shared/rosterReads'
import { unitBattleDetailsIn } from '../shared/unitBattleDetails'
import { vsCurrentOf } from '../shared/vsCurrent'
import { actsOutsideCombat, textFactsOfVsData } from '../shared/vsDataEffects'
import { vsRosterData, vsRosterDefinitions } from '../shared/vsDataLegality'
import { vsTransportsIndex } from '../shared/vsDataAttachments'
import { vsProfilesIndex } from '../shared/vsDataProfiles'
import { bookOf } from './catalogue.fixtures'
import { record } from '../core/vsRecord.fixtures'

// A list of VS picks checked as a list is (`calculateRosterPrice`), where the joiners have no catalogue datasheet, as once
// the catalogue is gone: who each joins comes from its VS Data attachment record, by VS Data IDs.
const units: Record<string, [name: string, keywords: string[]]> = {
  'host.lord': ['Lord', ['CHARACTER', 'INFANTRY']],
  'host.second-lord': ['Second Lord', ['CHARACTER', 'INFANTRY']],
  'host.apothecary': ['Apothecary', ['CHARACTER', 'INFANTRY']],
  'host.guard': ['Guard', ['INFANTRY']],
  'host.squad': ['Squad', ['INFANTRY']],
  'host.troopers': ['Troopers', ['BATTLELINE', 'INFANTRY']],
  'host.technomancer': ['Technomancer', ['CHARACTER', 'INFANTRY', 'CRYPTEK']],
  'host.chronomancer': ['Chronomancer', ['CHARACTER', 'INFANTRY', 'CRYPTEK']],
  'host.warriors': ['Warriors', ['INFANTRY']],
  'host.destroyers': ['Lokhust Destroyers', ['INFANTRY', 'DESTROYER CULT']],
  'host.inquisitor': ['Inquisitor', ['CHARACTER', 'INFANTRY']],
  'host.prime': ['Prime', ['CHARACTER', 'INFANTRY']],
  'host.executioner': ['Executioner', ['CHARACTER', 'INFANTRY']],
  'host.sanctifiers': ['Sanctifiers', ['INFANTRY']],
  'other.sanctifiers': ['Sanctifiers', ['INFANTRY', 'RETINUE']],
  'host.agent': ['Agent', ['CHARACTER', 'INFANTRY']],
  'host.tank': ['Tank', ['VEHICLE']],
  'host.rhino': ['Rhino', ['VEHICLE', 'TRANSPORT']],
}
const rhinoCapacity = { loads: [[{ limit: 12, count: 'models' as const, selectors: ['INFANTRY'] }]] }
const vsIds = {
  books: { cat: 'host' },
  detachments: { bridgehead: 'host.bridgehead', 'cursed-legion': 'host.cursed-legion' },
  units: {
    guard: 'host.guard',
    sanctifiers: 'host.sanctifiers',
    'agents-sanctifiers': 'other.sanctifiers',
  },
  enhancements: {},
}
const catalogueName = (id: string) => ({ guard: 'Guard', sanctifiers: 'Sanctifiers', 'agents-sanctifiers': 'Sanctifiers' })[id]
const vsRoster = vsRosterData(
  {
    release: 'test',
    rulesVersion: { edition: '11th', update: 'MFM 1.6' },
    unavailable: [],
    points: [],
    definitions: {
      faction: { host: record('Host', {}) },
      unit: Object.fromEntries([
        // Scions are BATTLELINE only in the Bridgehead Detachment with a Prime as the Warlord, as Tempestus Scions are.
        [
          'host.scions',
          record('Scions', {
            faction: 'host',
            keywords: ['INFANTRY'],
            sizes: [1],
            conditionalKeywords: [{ keywords: ['BATTLELINE'], when: { detachment: 'host.bridgehead', warlord: 'host.prime.model' } }],
          }),
        ],
        ...Object.entries(units).map(([id, [name, keywords]]) => [
          id,
          record(name, { faction: 'host', keywords, sizes: [1], ...(id === 'host.rhino' ? { abilities: ['host.rhino.transport'] } : {}) }),
        ]),
      ]),
      model: Object.fromEntries(
        [...Object.entries(units), ['host.scions', ['Scions']] as const].map(([id, [name]]) => [
          `${id}.model`,
          record(name, { unit: id, min: 1, max: 1, wargear: {} }),
        ]),
      ),
      detachment: {
        'host.bridgehead': record('Bridgehead', { faction: 'host' }),
        // Vanguard gives a Leader of INFANTRY Infiltrators; only a shelf whose book fields the Detachment buys it (`vanguard`).
        'host.cursed-legion': record('Cursed Legion', { faction: 'host', rules: ['host.cursed-legion.vanguard'] }),
      },
      'transport-profile': { 'host.rhino': record('Rhino', { unit: 'host.rhino', capacity: rhinoCapacity }) },
      'unit-profile': { 'host.rhino': record('Rhino', { unit: 'host.rhino', toughness: 9, save: 3, wounds: 10 }) },
      attachment: {
        'host.lord': { name: 'Lord', data: { unit: 'host.lord', leads: ['host.guard', 'host.squad'] } },
        'host.second-lord': { name: 'Second Lord', data: { unit: 'host.second-lord', leads: ['host.guard', 'host.squad'] } },
        'host.apothecary': {
          name: 'Apothecary',
          data: { unit: 'host.apothecary', supports: ['host.guard', 'host.squad', 'host.destroyers'] },
        },
        'host.technomancer': { name: 'Technomancer', data: { unit: 'host.technomancer', supports: ['host.warriors'] } },
        // A Cryptek whose record makes it a Leader, as Crypteks were before they became Support units.
        'host.chronomancer': { name: 'Chronomancer', data: { unit: 'host.chronomancer', leads: ['host.warriors'] } },
        // An Agent leads another army's Sanctifiers, not this book's, as Inquisitors lead the Agents' and not the Sisters'.
        'host.agent': { name: 'Agent', data: { unit: 'host.agent', leads: ['other.sanctifiers'] } },
        // A Prime leads the Squad, beside the Lord too, and supports the Guard outside Bridgehead, as a Master of Executions
        // supports Chosen outside Pactbound Zealots.
        'host.prime': {
          name: 'Prime',
          data: {
            unit: 'host.prime',
            leads: ['host.squad'],
            conditional: [{ role: 'supports', units: ['host.guard'], when: { withoutDetachment: 'host.bridgehead' } }],
            withAnotherLeader: [{ units: ['host.squad'], besideUnits: ['host.lord'] }],
          },
        },
        // An Executioner leads the Guard and supports it outside Bridgehead too, as a Master of Executions leads Chosen, and
        // leads units of a keyword of two words.
        'host.executioner': {
          name: 'Executioner',
          data: {
            unit: 'host.executioner',
            leads: ['host.guard'],
            conditional: [
              { role: 'supports', units: ['host.guard'], when: { withoutDetachment: 'host.bridgehead' } },
              { role: 'leads', keywords: ['JUMP PACK'] },
            ],
          },
        },
        // An Inquisitor leads BATTLELINE INFANTRY units, as Inquisitor Greyfax does.
        'host.inquisitor': {
          name: 'Inquisitor',
          data: { unit: 'host.inquisitor', conditional: [{ role: 'leads', keywords: ['BATTLELINE', 'INFANTRY'] }] },
        },
      },
      // A VS pick keeps only an Enhancement the release defines (`vsPickIn`), here its v0.18.29 record's eligibility.
      enhancement: {
        'host.cursed-legion.murdermind': record('Murdermind', {
          detachment: 'host.cursed-legion',
          type: 'model',
          eligibility: { anyOf: [{ keywords: ['CRYPTEK'] }] },
        }),
      },
    },
  },
  // The Guard alone has a catalogue datasheet, so a VS-only Leader can join a catalogue pick too; the Squad is VS-only.
  // This book fields both Sanctifiers units under the one name: its own, and another army's, as the Sisters' book fields
  // the Imperial Agents' Sanctifiers beside its own.
  vsIds,
  null,
  catalogueName,
)
const selectionEntries = [
  { id: 'guard', name: 'Guard', type: 'unit' as const },
  { id: 'sanctifiers', name: 'Sanctifiers', type: 'unit' as const },
  { id: 'agents-sanctifiers', name: 'Sanctifiers', type: 'unit' as const },
]
const shelfOf = (book: ReturnType<typeof bookOf>, facts: Record<string, unknown> = {}, names: Record<string, string> = {}) =>
  ({
    ...book,
    attachments: vsRoster.attachments,
    vsRoster: {
      ...vsRoster,
      abilities: { records: { byId: {}, bySheet: {} }, names: { 'host.rhino.transport': 'Transport', ...names } },
      // Murdermind's rule lets its bearer join Lokhust Destroyers, as its v0.18.29 record's `attachment` fact says.
      facts: {
        'ability:host.cursed-legion.murdermind': textFactsOfVsData({ attachment: { units: ['Lokhust Destroyers'], role: 'supports' } }),
        ...facts,
      },
    },
    vs: vsCurrentOf(vsRoster, 'mfm-1-7'),
    // The stat lines and transports the loader reads (`vsProfilesIndex`), which a unit only VS Data defines has none of.
    vsProfiles: {
      ...vsProfilesIndex(vsRosterDefinitions(vsRoster), vsIds.units, null, [], catalogueName),
      transports: vsTransportsIndex(vsRosterDefinitions(vsRoster), vsIds.units, null),
    },
  }) as unknown as LoadedCatalogue
const loaded = shelfOf(bookOf({ selectionEntries }))
// The book fielding Cursed Legion as a Detachment, so a list buying it holds its rules' grants (`abilitiesFromDetachments`).
const vanguard = shelfOf(
  bookOf({
    sharedSelectionEntries: [
      {
        id: 'detachment',
        name: 'Detachment',
        type: 'upgrade',
        selectionEntryGroups: [
          { id: 'detachments', name: 'Detachment', selectionEntries: [{ id: 'cursed-legion', name: 'Cursed Legion', type: 'upgrade' }] },
        ],
      },
    ],
    selectionEntries,
  }),
  {
    'ability:host.cursed-legion.vanguard': textFactsOfVsData({
      grants: {
        abilities: [
          {
            ability: 'Infiltrators',
            core: { ability: 'infiltrators' },
            recipientKeywords: ['INFANTRY'],
            to: 'leader',
            named: true,
            whileAttached: true,
          },
        ],
      },
      combat: null,
    }),
  },
  { 'host.cursed-legion.vanguard': 'Vanguard' },
)
const picked = (unit: string, attachedTo?: number, enhancement?: string): RosterPick => ({
  entryId: `vs:${unit}`,
  ...(attachedTo === undefined ? {} : { attachedTo }),
  vs: { models: { [`${unit}.model`]: 1 }, options: {}, ...(enhancement ? { enhancement } : {}) },
})
const problems = (picks: RosterPick[], detachmentIds: string[] = []) =>
  (
    calculateRosterPrice(
      { catalogueId: 'cat', detachmentIds, disposition: null, waivedRules: ['warlord'], limit: 2000, units: picks },
      loaded,
      null,
    )?.errors ?? []
  )
    .map((error) => error.message)
    .filter((message) => /^(cannot|must be attached)/.test(message))

describe("a VS-only unit's attachments, as a list checks them", () => {
  it('lets a Leader join the bodyguard its record names, and no other unit', () => {
    expect([problems([picked('host.squad'), picked('host.lord', 0)]), problems([picked('host.tank'), picked('host.lord', 0)])]).toEqual([
      [],
      ['cannot be attached to Tank'],
    ])
  })

  it('names the Leader already leading a bodyguard by its VS Data name', () => {
    expect(problems([picked('host.squad'), picked('host.lord', 0), picked('host.second-lord', 0)])).toEqual([
      'cannot lead Squad, which is already led by Lord',
    ])
  })

  it('needs a Support unit to be attached', () => {
    expect([problems([picked('host.apothecary')]), problems([picked('host.squad'), picked('host.apothecary', 0)])]).toEqual([
      ['must be attached to a Bodyguard unit'],
      [],
    ])
  })

  it('lets a list playing without the list rules leave a Support unit on its own, but not attach a unit to itself', () => {
    const blocked = (unit: RosterPick, waivedRules: FormatRuleId[]) => {
      const list = { catalogueId: 'cat', detachmentIds: [], disposition: null, waivedRules, limit: 2000, units: [unit] }
      return blockingErrors(calculateRosterPrice(list, loaded, null)!.errors, waivedRules)
        .map((error) => error.message)
        .filter((message) => /^(cannot|must be attached)/.test(message))
    }
    const alone = picked('host.apothecary')
    expect([blocked(alone, []), blocked(alone, ['list-rules']), blocked(picked('host.apothecary', 0), ['list-rules'])]).toEqual([
      ['must be attached to a Bodyguard unit'],
      [],
      ['cannot be attached to itself'],
    ])
  })

  it("lets a Cryptek holding Murdermind support Lokhust Destroyers, as its rule's fact says, and not without it", () => {
    // The list buys Murdermind's Detachment, as a list keeps only the Enhancements it buys (`boughtEnhancements`).
    expect([
      problems([picked('host.destroyers'), picked('host.technomancer', 0, 'host.cursed-legion.murdermind')], ['cursed-legion']),
      problems([picked('host.destroyers'), picked('host.technomancer', 0)], ['cursed-legion']),
    ]).toEqual([[], ['cannot be attached to Lokhust Destroyers']])
  })

  it("takes a Support place in Lokhust Destroyers by Murdermind's role, not its Leader record's, and its card and frozen row say so", () => {
    // The Chronomancer leads by its record, but Murdermind's fact names the Destroyers' Support role, so a second Support
    // unit is refused there, in the Support unit's words.
    const destroyers = [picked('host.destroyers'), picked('host.chronomancer', 0, 'host.cursed-legion.murdermind')]
    const priced = calculateRosterExportPrice(
      { catalogueId: 'cat', detachmentIds: ['cursed-legion'], disposition: null, waivedRules: ['warlord'], limit: 2000, units: destroyers },
      loaded,
      null,
    )!
    expect([
      problems([...destroyers, picked('host.apothecary', 0)], ['cursed-legion']),
      priced.units[1]?.joinRole,
      sealedTextFacts({ catalogueId: 'cat', picks: destroyers }, priced, loaded).units.get(1)?.joinRole,
    ]).toEqual([['cannot support Lokhust Destroyers, which is already supported by Chronomancer'], 'support', 'support'])
  })

  it('gives a unit the role it takes in the unit it is attached to, not in the bodyguard at the end of a chain', () => {
    // The Chronomancer leads Warriors by its record; Murdermind's Support role names only the Destroyers at the chain's end.
    const chain = [picked('host.destroyers'), picked('host.warriors', 0), picked('host.chronomancer', 1, 'host.cursed-legion.murdermind')]
    const priced = calculateRosterExportPrice(
      { catalogueId: 'cat', detachmentIds: ['cursed-legion'], disposition: null, waivedRules: ['warlord'], limit: 2000, units: chain },
      loaded,
      null,
    )!
    expect(priced.units[2]?.joinRole).toBe('leader')
  })

  it("gives a Leader's Detachment grant to a Cryptek leading Warriors, and not to one Murdermind makes support Lokhust Destroyers", () => {
    // Both join INFANTRY by the Chronomancer's Leader record, but in the Destroyers it takes the Support place, so a whole
    // list reads its deployment by that place, as its card does, and Vanguard's Infiltrators stay the Leader's.
    const prebattle = (picks: RosterPick[]) =>
      calculateRosterPrice(
        { catalogueId: 'cat', detachmentIds: ['cursed-legion'], disposition: null, waivedRules: ['warlord'], limit: 2000, units: picks },
        vanguard,
        null,
      )?.units.map((unit) => [unit.joinRole ?? null, unit.prebattleRules])
    expect([
      prebattle([picked('host.warriors'), picked('host.chronomancer', 0)]),
      prebattle([picked('host.destroyers'), picked('host.chronomancer', 0, 'host.cursed-legion.murdermind')]),
    ]).toEqual([
      [
        [null, []],
        ['leader', ['infiltrators']],
      ],
      [
        [null, []],
        ['support', []],
      ],
    ])
  })

  it('lets a keyword Leader join a unit only where the list gives it that keyword, and not elsewhere', () => {
    // Scions are BATTLELINE, which the Inquisitor leads, only in Bridgehead with a Prime as the Warlord.
    const prime = { ...picked('host.prime'), vs: { models: { 'host.prime.model': 1 }, options: {}, warlord: 'host.prime.model' } }
    expect([
      problems([picked('host.scions'), picked('host.inquisitor', 0), prime], ['bridgehead']),
      problems([picked('host.scions'), picked('host.inquisitor', 0), prime]),
    ]).toEqual([[], ['cannot be attached to Scions']])
  })

  it('admits a Leader to the unit its record names, and not to another of that name the book fields', () => {
    const own = { entryId: 'sanctifiers', vs: { models: { 'host.sanctifiers.model': 1 }, options: {} } }
    const agents = { entryId: 'agents-sanctifiers', vs: { models: { 'other.sanctifiers.model': 1 }, options: {} } }
    expect([problems([own, picked('host.agent', 0)]), problems([agents, picked('host.agent', 0)])]).toEqual([
      ['cannot be attached to Sanctifiers'],
      [],
    ])
  })

  it('prints each host in the role its record gives it in some armies, a host it joins by keywords, and who it leads beside', () => {
    const sheet = (unit: string) =>
      rosterLoadoutDatasheets(
        loaded,
        { catalogueId: 'cat', entryId: `vs:${unit}`, detachmentIds: [], picks: [picked(unit)], pickIndex: 0 },
        null,
      ).selected
    const hosts = (unit: string) => sheet(unit)?.attachments.map(({ kind, name }) => `${kind}: ${name}`)
    expect([hosts('host.prime'), sheet('host.prime')?.leadsBeside, hosts('host.inquisitor'), hosts('host.executioner')]).toEqual([
      ['leader: Squad', 'support: Guard'],
      [{ hosts: ['Squad'], beside: ['Lord'] }],
      ['leader: Troopers', 'leader: Battleline Infantry units'],
      ['leader: Guard', 'support: Guard', 'leader: Jump Pack units'],
    ])
  })

  it('lets a VS-only Leader join a bodyguard picked from its catalogue datasheet', () => {
    expect(problems([{ entryId: 'guard', vs: { models: { 'host.guard.model': 1 }, options: {} } }, picked('host.lord', 0)])).toEqual([])
  })
})

it("keeps a VS-only transport's capacity and Transport ability for a battle, read by its VS Data unit", () => {
  expect(unitBattleDetailsIn(loaded, 'cat', ['vs:host.rhino'])).toEqual([
    {
      entryId: 'vs:host.rhino',
      wounds: 10,
      transportCapacity: vsTransport(rhinoCapacity, () => undefined),
      transportAbility: 'host.rhino.transport',
    },
  ])
})

it('keeps the units a transport splits in two, as its Transport ability states them', () => {
  const splitsUnit = { selectors: ['TROOPERS'], unsplitOnly: true, oneHalfKeeps: ['Cherub'] }
  // It stays a rule the simulator lists as not calculated, as it was before Praetorium read it.
  expect(actsOutsideCombat(textFactsOfVsData({ roster: { splitsUnit, movement: ['advance-and-charge'] } }))).toBe(true)
  expect(actsOutsideCombat(textFactsOfVsData({ roster: { splitsUnit } }))).toBe(false)
  const splitting = shelfOf(bookOf({ selectionEntries }), {
    'ability:host.rhino.transport': textFactsOfVsData({ roster: { splitsUnit } }),
  })
  expect(unitBattleDetailsIn(splitting, 'cat', ['vs:host.rhino'])[0]?.splitsUnit).toEqual({
    selectors: ['TROOPERS'],
    oneHalfKeeps: ['Cherub'],
  })
})

it('keeps a transport split when the ability linked by its profile is renamed', () => {
  const splitAbility = 'host.rhino.transport'
  const splitting = shelfOf(
    bookOf({ selectionEntries }),
    { [`ability:${splitAbility}`]: textFactsOfVsData({ roster: { splitsUnit: { selectors: ['TROOPERS'] } } }) },
    { [splitAbility]: 'Split the Squad' },
  )
  const construction = vsRoster.construction
  const linked = {
    ...splitting,
    vsRoster: {
      ...splitting.vsRoster!,
      construction: {
        ...construction,
        definitions: {
          ...construction.definitions,
          'transport-profile': { 'host.rhino': record('Rhino', { unit: 'host.rhino', capacity: rhinoCapacity, splitAbility }) },
        },
      },
    },
  }
  expect(unitBattleDetailsIn(linked, 'cat', ['vs:host.rhino'])[0]).toMatchObject({
    transportAbility: splitAbility,
    splitsUnit: { selectors: ['TROOPERS'] },
  })
})
