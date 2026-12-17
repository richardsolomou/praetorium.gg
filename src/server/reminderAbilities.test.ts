import { describe, expect, it } from 'vitest'
import type { Catalogue } from '../core/catalogue'
import { abilityRemindersFromRosters } from '../core/reminders'
import { routeSlug } from '../core/slug'
import { datasheetReminderAbilities, fieldingReminders } from '../shared/reminderAbilities'
import type { LoadedCatalogue } from '../shared/catalogueIndex'
import type { LoadedRules } from '../shared/rules'
import { vsCurrentOf } from '../shared/vsCurrent'
import { vsRosterData } from '../shared/vsDataLegality'
import { ability, bookOf, shelfOf } from './catalogue.fixtures'

const book = bookOf({
  sharedRules: [{ id: 'deep-strike-rule', name: 'Deep Strike', description: 'Arrive from reserves.' }],
  sharedSelectionEntries: [{ id: 'orb', name: 'Orb', type: 'upgrade', profiles: [ability('orb-ability', 'Resurrection Orb')] }],
  selectionEntries: [
    {
      id: 'lord',
      name: 'Lord',
      type: 'model',
      profiles: [ability('shroud', 'Translocation Shroud')],
      infoGroups: [
        {
          id: 'core',
          name: 'Core',
          infoLinks: [{ id: 'lord-deep-strike', targetId: 'deep-strike-rule', name: 'Deep Strike', type: 'rule' }],
        },
      ],
    },
    {
      id: 'warrior',
      name: 'Warrior',
      type: 'model',
      infoGroups: [
        {
          id: 'core',
          name: 'Core',
          infoLinks: [{ id: 'warrior-deep-strike', targetId: 'deep-strike-rule', name: 'Deep Strike', type: 'rule' }],
        },
      ],
    },
  ],
})
const roster = { catalogueId: 'cat', detachmentIds: [], picks: [{ entryId: 'lord' }, { entryId: 'warrior' }, { entryId: 'lord' }] }
const timings = [{ moment: 'turn-start' as const, phase: null, turn: 'your-turn' as const }]
const units = roster.picks.map((pick, key) => ({ key, name: pick.entryId, choices: [] }))

describe('the abilities a roster’s units hold for alerts', () => {
  it('names a datasheet ability on each unit showing it', () => {
    expect(datasheetReminderAbilities(book, null, roster).map(([key, abilities]) => [key, abilities.includes('datasheet:shroud')])).toEqual(
      [
        [0, true],
        [1, false],
        [2, true],
      ],
    )
  })

  it('names a core ability alike on every datasheet linking it', () => {
    expect(datasheetReminderAbilities(book, null, roster).every(([, abilities]) => abilities.includes('core:deep-strike'))).toBe(true)
  })

  it('freezes an alert for every unit holding the ability', () => {
    expect(
      fieldingReminders(book, null, roster, units, [
        { key: 'datasheet:shroud', ability: 'Translocation Shroud', description: '', timings },
      ]).map((reminder) => reminder.unit?.index),
    ).toEqual([0, 2])
  })

  it('fields an alert with the text its ability prints now', () => {
    expect(
      fieldingReminders(book, null, roster, units, [
        { key: 'datasheet:shroud', ability: 'Translocation Shroud', description: 'Text from an older snapshot', timings },
      ])[0]?.description,
    ).toBe('Translocation Shroud text')
  })

  it('fields an enhancement alert with the text its chosen option prints now', () => {
    expect(
      fieldingReminders(
        book,
        null,
        roster,
        [
          {
            key: 1,
            name: 'Warrior',
            choices: [{ kind: 'enhancement', chosen: 'casket', options: [{ id: 'casket', description: 'Now' }] }],
          },
        ],
        [{ key: 'enhancement:casket', ability: 'Casket', description: 'Then', timings }],
      )[0]?.description,
    ).toBe('Now')
  })

  it('freezes an alert for a chosen enhancement', () => {
    expect(
      fieldingReminders(
        book,
        null,
        roster,
        [{ key: 1, name: 'Warrior', choices: [{ kind: 'enhancement', chosen: 'casket' }] }],
        [{ key: 'enhancement:casket', ability: 'Casket', description: '', timings }],
      ).map((reminder) => reminder.key),
    ).toEqual(['enhancement:casket:1'])
  })

  // An alert reads its rule's summary by the record its unit's datasheet ability stands for, or by the one pricing files
  // a chosen Enhancement under, and never by its words.
  it('freezes the VS Data record each unit’s ability and chosen Enhancement read their summaries by', () => {
    const vsRoster = {
      ...vsRosterData(
        { release: 'test', rulesVersion: { edition: '11th', update: 'test' }, unavailable: [], points: [], definitions: {} },
        { books: {}, detachments: {}, units: {}, enhancements: {} },
        null,
        () => undefined,
      ),
      abilities: { records: { byId: {}, bySheet: { 'lord/shroud': 'ability:host.lord.shroud' } }, names: {} },
    }
    const linked = { ...book, vsRoster, vs: vsCurrentOf(vsRoster, 'test') } as unknown as LoadedCatalogue
    const casket = [{ kind: 'enhancement' as const, chosen: 'casket', options: [{ id: 'casket', vsDataId: 'host.guard.casket' }] }]
    expect(
      fieldingReminders(
        linked,
        null,
        roster,
        units.map((unit) => (unit.key === 1 ? { ...unit, choices: casket } : unit)),
        [
          { key: 'datasheet:shroud', ability: 'Translocation Shroud', description: '', timings },
          { key: 'enhancement:casket', ability: 'Casket', description: '', timings },
        ],
      ).map(({ key, vsDataId }) => [key, vsDataId]),
    ).toEqual([
      ['datasheet:shroud:0', 'host.lord.shroud'],
      ['datasheet:shroud:2', 'host.lord.shroud'],
      ['enhancement:casket:1', 'host.guard.casket'],
    ])
  })

  describe('a detachment upgrade the datasheet lists as wargear', () => {
    const catalogueBook = bookOf({
      sharedSelectionEntries: [
        {
          id: 'wrapper',
          name: 'Detachment',
          type: 'upgrade',
          selectionEntryGroups: [
            { id: 'choices', name: 'Detachment', selectionEntries: [{ id: 'assets', name: 'Subversion Assets', type: 'upgrade' }] },
          ],
        },
      ],
      selectionEntries: [
        {
          id: 'incursors',
          name: 'Incursor Squad',
          type: 'unit',
          selectionEntries: [
            {
              id: 'dark',
              name: 'Death in the Dark',
              type: 'upgrade',
              constraints: [{ id: 'min', type: 'min', value: 1, field: 'selections', scope: 'parent' }],
              profiles: [ability('dark-ability', 'Death in the Dark')],
            },
          ],
        },
      ],
    } as never)
    // VS Data's record of the Detachment types Death in the Dark an Upgrade, which a unit takes.
    const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
    const vsRoster = vsRosterData(
      {
        release: 'test',
        rulesVersion: { edition: '11th', update: 'test' },
        unavailable: [],
        points: [],
        definitions: {
          faction: { host: record('Host', {}) },
          detachment: { 'host.subversion': record('Subversion Assets', { faction: 'host', enhancements: ['host.subversion.death'] }) },
          enhancement: {
            'host.subversion.death': record('Death in the Dark (Upgrade)', {
              detachment: 'host.subversion',
              type: 'upgrade',
              eligibility: { anyOf: [] },
            }),
          },
        },
      },
      { books: { cat: 'host' }, detachments: { assets: 'host.subversion' }, units: {}, enhancements: {} },
      null,
      () => undefined,
    )
    const upgradeBook = { ...catalogueBook, vsRoster }
    const rules = { factionKeys: new Map(), detachmentDetails: new Map() } as Partial<LoadedRules> as LoadedRules
    const upgradeRoster = { catalogueId: 'cat', detachmentIds: [], picks: [{ entryId: 'incursors' }] }

    it('keys it as the upgrade the builder shows', () => {
      expect(datasheetReminderAbilities(upgradeBook, rules, upgradeRoster)).toEqual([[0, ['upgrade:dark-ability']]])
    })

    it('fields an alert a roster kept on a unit before alerts moved to the account', () => {
      const legacy = {
        key: 'upgrade:dark-ability:0',
        ability: 'Death in the Dark',
        description: '',
        unit: { index: 0, name: 'Incursors' },
        timings,
      }
      expect(
        fieldingReminders(
          upgradeBook,
          rules,
          upgradeRoster,
          [{ key: 0, name: 'Incursor Squad', choices: [] }],
          abilityRemindersFromRosters([{ updatedAt: 0, reminders: [legacy] }]),
        ).map((reminder) => reminder.key),
      ).toEqual(['upgrade:dark-ability:0'])
    })
  })
})

// The book's own Guard Detachment, whose VS Data record lists its rules (Oath of Steel unless a test names others), and
// another faction's Raid, which a list of this book can store but never buys.
describe('a fielded Detachment rule’s alert', () => {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  // A reading of the book whose Guard Detachment VS Data gives `guardRules`, by record ID and name.
  const readingOf = (guardRules: Record<string, string>, catalogue: Partial<Catalogue> = {}) => {
    const vsRoster = {
      ...vsRosterData(
        {
          release: 'test',
          rulesVersion: { edition: '11th', update: 'test' },
          unavailable: [],
          points: [],
          definitions: {
            faction: { host: record('Host', {}), other: record('Other', {}) },
            unit: { 'host.mob': record('Mob', { faction: 'host', keywords: ['INFANTRY'], sizes: [1] }) },
            detachment: {
              'host.guard': record('Guard', { faction: 'host', rules: Object.keys(guardRules) }),
              'other.raid': record('Raid', { faction: 'other', rules: ['other.raid.havoc'] }),
            },
          },
        },
        { books: { cat: 'host' }, detachments: { guard: 'host.guard', raid: 'other.raid' }, units: { mob: 'host.mob' }, enhancements: {} },
        null,
        (id) => ({ mob: 'Mob' })[id],
      ),
      abilities: { records: { byId: {}, bySheet: {} }, names: { ...guardRules, 'other.raid.havoc': 'Havoc' } },
    }
    return {
      ...shelfOf({ selectionEntries: [{ id: 'mob', name: 'Mob', type: 'unit' }], ...catalogue }),
      vsRoster,
      vs: vsCurrentOf(vsRoster, 'test'),
    } as unknown as LoadedCatalogue
  }
  const loaded = readingOf({ 'host.guard.oath': 'Oath of Steel' })
  const alert = (key: string) => ({ key, ability: key, description: '', timings })
  const fielded = (detachmentIds: string[], keys: string[], reading = loaded, rules: LoadedRules | null = null) =>
    fieldingReminders(reading, rules, { catalogueId: 'cat', detachmentIds, picks: [] }, [], keys.map(alert))

  // A rule only VS Data lists has no words to save, so its alert reads by the record alone.
  it('freezes the record of a bought Detachment’s rule under the key its alert was saved by, and none for a card-only rule', () => {
    expect(fielded(['guard'], ['detachment:guard/oath-of-steel', 'detachment:guard/card-only'])).toEqual([
      { ...alert('detachment:guard/oath-of-steel'), key: 'detachment:guard/oath-of-steel:army', vsDataId: 'host.guard.oath' },
      { ...alert('detachment:guard/card-only'), key: 'detachment:guard/card-only:army' },
    ])
  })

  // An earlier rules version buys every Detachment a list stores, so there the borrowed one still alerts.
  it('alerts for a borrowed Detachment only where the list buys it, with its record', () => {
    expect([
      fielded(['guard', 'raid'], ['detachment:raid/havoc']),
      fielded(['guard', 'raid'], ['detachment:raid/havoc'], { ...loaded, vs: undefined }).map(({ key, vsDataId }) => [key, vsDataId]),
    ]).toEqual([[], [['detachment:raid/havoc:army', 'other.raid.havoc']]])
  })

  // Each rule the catalogue prints freezes the record its reference joins it to (`withVsDetachmentRecord`): by the same
  // name, then by a near name only where one record is near, so no earlier rule takes the record whose name a later rule
  // prints exactly. The row takes the record's name, under which its alert is saved.
  it('freezes each catalogue rule’s record by its exact name, then the single record near its name, under the record’s name', () => {
    const catalogueRules = [
      { id: 'oaths', name: 'Oaths of Steel', description: 'Its name exactly, and near Oath of Steel.' },
      { id: 'blade', name: 'Blade Unbroken', description: 'Near one record.' },
      { id: 'wall', name: 'Shield Wall', description: 'Near two records.' },
    ]
    const carded = readingOf(
      {
        'host.guard.oath': 'Oath of Steel',
        'host.guard.oaths': 'Oaths of Steel',
        'host.guard.blades': 'Blades Unbroken',
        'host.guard.walls': 'Shield Walls',
        'host.guard.shields': 'Shields Wall',
      },
      {
        sharedSelectionEntries: [
          {
            id: 'wrapper',
            name: 'Detachment',
            type: 'upgrade',
            selectionEntryGroups: [
              {
                id: 'choices',
                name: 'Detachment',
                selectionEntries: [{ id: 'guard', name: 'Guard', type: 'upgrade', rules: catalogueRules }],
              },
            ],
          },
        ],
      },
    )
    const guard = { id: 'guard', name: 'Guard', points: 0, dispositions: [], rules: [], enhancements: [], upgrades: [], stratagems: [] }
    const rules = {
      attribution: 'Community data',
      factionKeys: new Map(),
      detachmentReferences: new Map(),
      detachmentDetails: new Map([['test-catalogue', new Map([['guard', guard]])]]),
      dispositions: new Map(),
    } as Partial<LoadedRules> as LoadedRules
    const keys = ['Oaths of Steel', 'Blades Unbroken', 'Shield Wall'].map((name) => `detachment:guard/${routeSlug(name)}`)
    expect(fielded(['guard'], keys, carded, rules).map(({ key, vsDataId }) => [key, vsDataId])).toEqual([
      ['detachment:guard/oaths-of-steel:army', 'host.guard.oaths'],
      ['detachment:guard/blades-unbroken:army', 'host.guard.blades'],
      ['detachment:guard/shield-wall:army', undefined],
    ])
  })
})
