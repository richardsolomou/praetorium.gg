import { describe, expect, it } from 'vitest'
import type { FixtureBook as Catalogue } from './catalogue.fixtures'
import { datasheetReminderAbilities, fieldingReminders } from '../shared/reminderAbilities'
import { textFactsOfVsData } from '../shared/vsDataEffects'
import type { LoadedCatalogue } from '../shared/catalogueIndex'
import type { LoadedRules } from '../shared/rules'
import { vsCurrentOf } from '../shared/vsCurrent'
import { vsRosterData } from '../shared/vsDataLegality'
import { ability, bookOf, shelfOf } from './catalogue.fixtures'
import { record } from '../core/vsRecord.fixtures'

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

describe('the abilities a roster’s units hold for alerts', () => {
  it('names a core ability alike on every datasheet linking it', () => {
    expect(datasheetReminderAbilities(book, null, roster).every(([, abilities]) => abilities.includes('core:deep-strike'))).toBe(true)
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
})

// The book's own Guard Detachment, whose VS Data record lists its rules (Oath of Steel unless a test names others), and
// another faction's Raid, which a list of this book can store but never buys.
describe('a fielded Detachment rule’s alert', () => {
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

  it('alerts for no borrowed Detachment the list does not buy', () => {
    expect(fielded(['guard', 'raid'], ['detachment:raid/havoc'])).toEqual([])
  })

  // The builder offers an alert only on a row the Detachment's page lists, so one saved for a row it no longer lists, as a
  // catalogue rule its record does not name, has no row to turn it off from and fields nothing.
  it('fields a Detachment rule’s alert under its record, and none for a rule the Detachment no longer lists', () => {
    const guard = { id: 'guard', name: 'Guard', points: 0, dispositions: [], rules: [], enhancements: [], upgrades: [], stratagems: [] }
    const rules = {
      attribution: 'Community data',
      factionKeys: new Map(),
      detachmentReferences: new Map(),
      detachmentDetails: new Map([['test-catalogue', new Map([['guard', guard]])]]),
      dispositions: new Map(),
    } as Partial<LoadedRules> as LoadedRules
    const withGuard = readingOf(
      { 'host.guard.oath': 'Oath of Steel' },
      {
        sharedSelectionEntries: [
          {
            id: 'wrapper',
            name: 'Detachment',
            type: 'upgrade',
            selectionEntryGroups: [
              { id: 'choices', name: 'Detachment', selectionEntries: [{ id: 'guard', name: 'Guard', type: 'upgrade' }] },
            ],
          },
        ],
      },
    )
    const keys = ['detachment:guard/oath-of-steel', 'detachment:guard/shield-wall']
    expect(fielded(['guard'], keys, withGuard, rules).map(({ key, vsDataId }) => [key, vsDataId])).toEqual([
      ['detachment:guard/oath-of-steel:army', 'host.guard.oath'],
    ])
  })

  // Nobody sets these: the rule's own timing and the rules it refers to say it moves units to reserves.
  describe('that can put units into Strategic Reserves', () => {
    const timing = { moment: 'phase-end' as const, phase: 'fight' as const, turn: 'opponent-turn' as const }
    const arrival = { moment: 'phase-start' as const, phase: 'movement' as const, turn: 'your-turn' as const }
    const withFacts = (facts: object) => {
      const reading = readingOf({ 'host.guard.oath': 'Oath of Steel' })
      return { ...reading, vsRoster: { ...reading.vsRoster, facts: { 'ability:host.guard.oath': facts } } } as unknown as LoadedCatalogue
    }
    const enhanced = (facts: object, settings: Parameters<typeof fieldingReminders>[4] = []) =>
      fieldingReminders(
        withFacts(facts),
        null,
        { catalogueId: 'cat', detachmentIds: [], picks: [] },
        [
          {
            key: 2,
            name: 'Lord',
            choices: [{ kind: 'enhancement', chosen: 'veil', options: [{ id: 'veil', vsDataId: 'host.guard.oath' }] }],
          },
        ],
        settings,
      )

    it('alerts without being set, only at the moment units leave', () => {
      expect(enhanced({ references: ['Strategic Reserves'], reminder: { timings: [timing, arrival] } })).toEqual([
        {
          key: 'enhancement:veil:2',
          ability: 'Oath of Steel',
          description: '',
          timings: [timing],
          unit: { index: 2, name: 'Lord' },
          vsDataId: 'host.guard.oath',
          toReserves: { timings: [timing] },
        },
      ])
    })

    it('keeps the timings of an alert the player set on the same rule, and adds that moment', () => {
      const [only, ...others] = enhanced({ references: ['Strategic Reserves'], reminder: { timings: [timing] } }, [
        alert('enhancement:veil'),
      ])
      expect(others).toEqual([])
      expect(only).toMatchObject({ timings: [timing, ...timings], toReserves: { timings: [timing] } })
    })

    it('asks at either player’s Fight phase and in the Command phase of the unit holding the rule', () => {
      const eitherFight = { ...timing, turn: 'either' as const }
      const command = { moment: 'phase-start' as const, phase: 'command' as const, turn: 'your-turn' as const }
      const [only] = enhanced({ references: ['Strategic Reserves'], reminder: { timings: [eitherFight, command, arrival] } })
      expect(only?.toReserves).toEqual({ timings: [eitherFight, command] })
    })

    // As Acrobatic Escape, whose Fight phase timing is for a Fall Back move.
    it('asks only at the moment VS Data types for the departure, though the rule never names Strategic Reserves', () => {
      const typed = (enters: object) => ({ ...textFactsOfVsData({ reserves: { enters } }), reminder: { timings: [timing, arrival] } })
      const [only] = enhanced(typed({ to: 'unit', when: [{ at: 'turn-end', turn: 'opponent' }], returns: 'next-movement' }))
      expect(only?.toReserves).toEqual({ timings: [{ moment: 'turn-end', phase: null, turn: 'opponent-turn' }] })
      expect(enhanced(typed({ to: 'unit', when: [{ at: 'phase-end', phase: 'command', turn: 'own' }], returns: 'same-phase' }))).toEqual([])
    })

    // As Shokk Attack Engine, used at any time in its player's Command phase.
    it('asks as a phase starts for a rule used at any time during it', () => {
      const during = { at: 'phase', phase: 'command', turn: 'own' }
      const [only] = enhanced(textFactsOfVsData({ reserves: { enters: { to: 'unit', when: [during] } } }))
      expect(only?.toReserves).toEqual({ timings: [{ moment: 'phase-start', phase: 'command', turn: 'your-turn' }] })
    })

    it('asks nothing about units leaving for a rule VS Data types as an arrival alone', () => {
      const facts = textFactsOfVsData({ reserves: { arrives: { to: 'unit', fromRound: 1 } } })
      expect(enhanced({ ...facts, references: ['Strategic Reserves'], reminder: { timings: [timing] } })).toEqual([])
    })

    it.each([
      ['the units a rule names, and not its bearer', ['HERNKYN'], [3]],
      ['every unit for a rule that names none', undefined, [2, 3]],
    ])('asks about %s', (_, recipientKeywords, units) => {
      const enters = { to: 'friendly', when: [{ at: 'phase-end', phase: 'fight', turn: 'opponent' }], recipientKeywords }
      const lord = {
        key: 2,
        name: 'Lord',
        keywords: ['CHARACTER'],
        choices: [{ kind: 'enhancement' as const, chosen: 'veil', options: [{ id: 'veil', vsDataId: 'host.guard.oath' }] }],
      }
      const pioneers = { key: 3, name: 'Pioneers', keywords: ['HERNKYN', 'MOUNTED'], choices: [] }
      const facts = textFactsOfVsData({ reserves: { enters } })
      const [only] = fieldingReminders(withFacts(facts), null, { catalogueId: 'cat', detachmentIds: [], picks: [] }, [lord, pioneers], [])
      expect(only?.toReserves).toEqual({ timings: [timing], units })
    })

    // Such a rule, as Numberless Horde, adds a new unit in reserves then and moves none off the table.
    it('asks nothing in the Command phase for a Detachment’s own rule', () => {
      const facts = { references: ['Strategic Reserves'], reminder: { timings: [{ ...arrival, phase: 'command' }] } }
      expect(fieldingReminders(withFacts(facts), null, { catalogueId: 'cat', detachmentIds: ['guard'], picks: [] }, [], [])).toEqual([])
    })

    it.each([
      ['refers to no Strategic Reserves', { references: ['Fight Phase'], reminder: { timings: [timing] } }],
      ['only brings units in', { references: ['Strategic Reserves'], reminder: { timings: [arrival] } }],
    ])('adds none for a rule that %s', (_, facts) => {
      expect(enhanced(facts)).toEqual([])
    })
  })
})
