import { describe, expect, it } from 'vitest'
import { bookOf } from '../../src/server/catalogue.fixtures'
import type { LoadedCatalogue } from '../../src/shared/catalogueIndex'
import { vsCurrentOf } from '../../src/shared/vsCurrent'
import { vsTransportsIndex } from '../../src/shared/vsDataAttachments'
import { vsRosterData, vsRosterDefinitions } from '../../src/shared/vsDataLegality'
import { vsProfilesIndex } from '../../src/shared/vsDataProfiles'
import {
  compareFrozen,
  type Frozen,
  type FrozenFile,
  frozenGate,
  type FrozenUnit,
  frozenListKey,
  freezeLists,
  readFrozenFile,
} from './frozenUnitsParity'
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

/** Lists as this projection freezes them, naming every field it froze. */
const current = (lists: Frozen) => ({ ...freezeLists([], { catalogueFor: () => null, rulesFor: () => null }), lists })
/** A file as the CLI writes it and the next run reads it back. */
const written = (file: unknown) => readFrozenFile(JSON.parse(JSON.stringify(file)))

describe('comparing frozen lists', () => {
  it('reports a list the head run no longer freezes instead of skipping it', () => {
    expect(compareFrozen(current({ kept: [unit()], dropped: [unit()] }), current({ kept: [unit()] }))).toMatchObject({
      lists: 2,
      same: 1,
      missing: 1,
    })
  })

  it('reports a list only the head run freezes', () => {
    expect(compareFrozen(current({ kept: [unit()] }), current({ kept: [unit()], new: [unit()] }))).toMatchObject({
      lists: 1,
      same: 1,
      added: 1,
    })
  })

  it('reports a unit frozen as another datasheet', () => {
    expect(compareFrozen(current({ list: [unit()] }), current({ list: [unit({ entryId: 'host-other' })] }))).toMatchObject({
      same: 0,
      entryId: 1,
    })
  })

  it('reports a unit that starts embarked in another transport', () => {
    expect(
      compareFrozen(
        current({ list: [unit({ startsEmbarkedIn: '1-host-rhino' })] }),
        current({ list: [unit({ startsEmbarkedIn: '2-host-rhino' })] }),
      ),
    ).toMatchObject({ same: 0, startsEmbarkedIn: 1, entryId: 0 })
  })

  it('reports a unit the head run no longer starts embarked, read back from a written file', () => {
    expect(
      compareFrozen(written(current({ list: [unit({ startsEmbarkedIn: '1-host-rhino' })] })), current({ list: [unit()] })),
    ).toMatchObject({ same: 0, startsEmbarkedIn: 1, unchecked: [] })
  })

  it('leaves embarks unchecked against a base file written before the gate froze them', () => {
    // Such a file is a bare map of list keys, and JSON dropped every unit's embark: it reads the same with or without one.
    expect(compareFrozen(written({ list: [unit()] }), current({ list: [unit({ startsEmbarkedIn: '1-host-rhino' })] }))).toMatchObject({
      same: 1,
      entryId: 0,
      startsEmbarkedIn: null,
      unchecked: ['startsEmbarkedIn'],
    })
  })
})

describe('the frozen units gate', () => {
  const before = current({ kept: [unit()], unpriced: null })

  it('passes when every list freezes the same units', () => {
    const gate = frozenGate(compareFrozen(before, current({ kept: [unit()], unpriced: null })))
    expect(gate.failed).toBe(false)
    expect(gate.lines.join('\n')).not.toMatch(/\d/)
  })

  /** The base's lists, with the priced one frozen as `head` instead. */
  const changed = (head: FrozenUnit) => current({ kept: [head], unpriced: null })

  it.each<{ change: string; field: string; after: FrozenFile }>([
    { change: 'a list the head run dropped', field: 'missing', after: current({ unpriced: null }) },
    { change: 'a list only the head run froze', field: 'added', after: current({ kept: [unit()], unpriced: null, new: [unit()] }) },
    { change: 'a list only the head run could price', field: 'built', after: current({ kept: [unit()], unpriced: [unit()] }) },
    { change: 'a list the head run could no longer price', field: 'unbuilt', after: current({ kept: null, unpriced: null }) },
    { change: 'another datasheet', field: 'entryId', after: changed(unit({ entryId: 'host-other' })) },
    { change: 'another model count', field: 'models', after: changed(unit({ models: 10 })) },
    { change: 'other wounds', field: 'wounds', after: changed(unit({ wounds: 3 })) },
    { change: 'other model lines', field: 'modelLines', after: changed(unit({ modelLines: [{ name: 'Sergeant', count: 1 }] })) },
    { change: 'other line wounds', field: 'lineWounds', after: changed(unit({ lineWounds: [3] })) },
    { change: 'other wargear', field: 'wargear', after: changed(unit({ wargear: ['bolt rifle'] })) },
    { change: 'another attachment', field: 'attachedTo', after: changed(unit({ attachedTo: '1-host-squad' })) },
    { change: 'another transport to start in', field: 'startsEmbarkedIn', after: changed(unit({ startsEmbarkedIn: '1-host-rhino' })) },
    { change: 'another transport capacity', field: 'transportCapacity', after: changed(unit({ transportCapacity: { main: 12 } })) },
  ])('fails on $change, naming $field without digits', ({ field, after }) => {
    const gate = frozenGate(compareFrozen(before, after))
    expect(gate.failed).toBe(true)
    expect(gate.lines).toContain(`  ${field}`)
    expect(gate.lines.join('\n')).not.toMatch(/\d/)
  })

  it('names each changed unit once by its VS Data ID, with what changed in any list', () => {
    const cobra = unit({ entryId: 'player-text-42', vsUnit: 'aeldari-2.cobra' })
    const mastodon = unit({ entryId: 'host-mastodon', vsUnit: 'space-marines.mastodon' })
    const typed = { ...mastodon, transportCapacity: { main: 12 } }
    const gate = frozenGate(
      compareFrozen(
        written(
          current({ one: [mastodon, cobra], two: [mastodon], three: [unit({ entryId: 'player-text-42' })], four: [cobra, mastodon] }),
        ),
        current({
          one: [typed, { ...cobra, wounds: 3 }],
          two: [{ ...typed, wounds: 3 }],
          three: [unit({ entryId: 'player-text-42', models: 10 })],
          four: [mastodon],
        }),
      ),
    )
    expect(gate.lines.filter((line) => line.includes(': '))).toEqual([
      '  a unit outside VS Data: models',
      '  aeldari-2.cobra: missing, wounds',
      '  space-marines.mastodon: transportCapacity, wounds',
    ])
    expect(gate.lines.join('\n')).not.toContain('player-text')
  })

  it('fails on a field the base file never froze', () => {
    const gate = frozenGate(compareFrozen(written({ kept: [unit()], unpriced: null }), current({ kept: [unit()], unpriced: null })))
    expect(gate).toEqual({ failed: true, lines: ['frozen units change:', '  unchecked: startsEmbarkedIn'] })
  })

  it('fails when there are no lists to compare', () => {
    expect(frozenGate(compareFrozen(current({}), current({}))).failed).toBe(true)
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
const loaded = { ...bookOf({}), vsRoster, vs: vsCurrentOf(vsRoster, 'mfm-1-7'), vsProfiles } as unknown as LoadedCatalogue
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
      frozen.lists[frozenListKey(list)]?.map(({ entryId, models, wounds, startsEmbarkedIn, transportCapacity, vsUnit }) => ({
        entryId,
        vsUnit,
        models,
        wounds,
        startsEmbarkedIn,
        main: (transportCapacity as { main?: unknown } | undefined)?.main,
      })),
    ).toEqual([
      {
        entryId: 'vs:orks.squiggoth',
        vsUnit: 'orks.squiggoth',
        models: 1,
        wounds: 18,
        startsEmbarkedIn: undefined,
        main: { capacity: 10, carries: 'ORKS INFANTRY' },
      },
      {
        entryId: 'vs:orks.squiggoth',
        vsUnit: 'orks.squiggoth',
        models: 1,
        wounds: 18,
        startsEmbarkedIn: '0-vs:orks.squiggoth',
        main: { capacity: 10, carries: 'ORKS INFANTRY' },
      },
    ])
  })
})
