import { describe, expect, it } from 'vitest'
import { bookOf } from '../../src/server/catalogue.fixtures'
import type { LoadedCatalogue } from '../../src/shared/catalogueIndex'
import { vsCurrentOf } from '../../src/shared/vsCurrent'
import { vsTransportsIndex } from '../../src/shared/vsDataAttachments'
import { vsRosterData, vsRosterDefinitions } from '../../src/shared/vsDataLegality'
import { vsProfilesIndex } from '../../src/shared/vsDataProfiles'
import { compareFrozen, type FrozenUnit, frozenListKey, freezeLists } from './frozenUnitsParity'
import type { SavedList } from './vsDataRosterParity'

const unit = (fields: Partial<FrozenUnit> = {}): FrozenUnit => ({
  entryId: 'host-squad',
  models: 5,
  wounds: 2,
  modelLines: undefined,
  lineWounds: undefined,
  wargear: [],
  attachedTo: undefined,
  startsEmbarkedIn: undefined,
  transportCapacity: undefined,
  ...fields,
})

describe('comparing frozen lists', () => {
  it('reports a list the head run no longer freezes instead of skipping it', () => {
    expect(compareFrozen({ kept: [unit()], dropped: [unit()] }, { kept: [unit()] })).toMatchObject({ lists: 2, same: 1, missing: 1 })
  })

  it('reports a list only the head run freezes', () => {
    expect(compareFrozen({ kept: [unit()] }, { kept: [unit()], new: [unit()] })).toMatchObject({ lists: 1, same: 1, added: 1 })
  })

  it('reports a unit frozen as another datasheet', () => {
    expect(compareFrozen({ list: [unit()] }, { list: [unit({ entryId: 'host-other' })] })).toMatchObject({ same: 0, entryId: 1 })
  })

  it('reports a unit that starts embarked in another transport', () => {
    expect(
      compareFrozen({ list: [unit({ startsEmbarkedIn: '1-host-rhino' })] }, { list: [unit({ startsEmbarkedIn: '2-host-rhino' })] }),
    ).toMatchObject({ same: 0, startsEmbarkedIn: 1, entryId: 0 })
  })
})

// A unit only VS Data defines, in a catalogue that defines nothing (as `vsTransportBattle.test.ts` fields it): a transport
// whose profiles alone give its wounds and capacity, fielded twice with the second starting embarked in the first.
const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
const vsRoster = vsRosterData(
  {
    release: 'test',
    rulesVersion: { edition: '11th', update: 'MFM 1.6' },
    unavailable: [],
    points: [],
    definitions: {
      faction: { orks: record('Orks', {}) },
      unit: {
        'orks.squiggoth': record('Squiggoth', {
          coreAbilities: [{ ability: 'deadly-demise', mortalWounds: 'D6' }],
          faction: 'orks',
          factionKeywords: ['ORKS'],
          keywords: ['MONSTER', 'TRANSPORT', 'SQUIGGOTH', 'ORKS'],
          legends: true,
          sizes: [1],
        }),
      },
      model: {
        'orks.squiggoth.squiggoth': record('Squiggoth', {
          unit: 'orks.squiggoth',
          min: 1,
          max: 1,
          wargear: { 'orks.squiggoth.gorin-horns': 1 },
          weapons: ['orks.squiggoth.kannon', 'orks.squiggoth.gorin-horns'],
        }),
      },
      wargear: {
        'orks.squiggoth.gorin-horns': record('Gorin’ horns', { unit: 'orks.squiggoth' }),
        'orks.squiggoth.kannon': record('Kannon', { unit: 'orks.squiggoth' }),
      },
      'unit-profile': {
        'orks.squiggoth': record('Squiggoth', { unit: 'orks.squiggoth', movement: 10, toughness: 10, save: 3, wounds: 18 }),
      },
      'transport-profile': {
        'orks.squiggoth': record('Squiggoth', {
          unit: 'orks.squiggoth',
          capacity: {
            excluded: [{ selectors: ['MEGA ARMOUR', 'JUMP PACK', 'GHAZGHKULL THRAKA'] }],
            loads: [[{ count: 'models', limit: 10, selectors: ['ORKS INFANTRY'] }]],
            whenEquipped: [{ pool: { count: 'models', limit: 6, selectors: ['ORKS INFANTRY'] }, wargear: 'orks.squiggoth.kannon' }],
          },
        }),
      },
    },
  },
  { books: { cat: 'orks' }, detachments: {}, units: {}, enhancements: {} },
  null,
  () => undefined,
)
const vsProfiles = {
  ...vsProfilesIndex(vsRosterDefinitions(vsRoster), {}, null, [], () => undefined),
  transports: vsTransportsIndex(vsRosterDefinitions(vsRoster), {}, null),
}
const loaded = { ...bookOf({}), vsRoster, vs: vsCurrentOf(vsRoster, 'mfm-1-6'), vsProfiles } as unknown as LoadedCatalogue
const squiggoth = { entryId: 'vs:orks.squiggoth', vs: { models: { 'orks.squiggoth.squiggoth': 1 }, options: {} } }
const list: SavedList = {
  kind: 'roster',
  id: 'list',
  catalogueId: 'cat',
  detachmentIds: [],
  disposition: null,
  limit: 2000,
  waivedRules: ['warlord'],
  picks: [squiggoth, { ...squiggoth, embarkedIn: 0 }],
}

describe('freezing a list of units only VS Data defines', () => {
  const frozen = freezeLists([list], { catalogueFor: () => loaded, rulesFor: () => null })

  it('freezes each unit by its VS Data entry, wounds, capacity and the transport it starts in', () => {
    expect(
      frozen[frozenListKey(list)]?.map(({ entryId, models, wounds, startsEmbarkedIn, transportCapacity }) => ({
        entryId,
        models,
        wounds,
        startsEmbarkedIn,
        main: (transportCapacity as { main?: unknown } | undefined)?.main,
      })),
    ).toEqual([
      {
        entryId: 'vs:orks.squiggoth',
        models: 1,
        wounds: 18,
        startsEmbarkedIn: undefined,
        main: { capacity: 10, carries: 'ORKS INFANTRY' },
      },
      {
        entryId: 'vs:orks.squiggoth',
        models: 1,
        wounds: 18,
        startsEmbarkedIn: '0-vs:orks.squiggoth',
        main: { capacity: 10, carries: 'ORKS INFANTRY' },
      },
    ])
  })
})
