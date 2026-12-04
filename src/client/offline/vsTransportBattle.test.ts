import { expect, it } from 'vitest'
import { packRuntimeData } from '../../contracts/runtimeData'
import { buildConstruction } from './constructionSource'
import { rosterSnapshot } from '../../core/rosterSnapshot'
import type { LoadedCatalogue } from '../../shared/catalogueIndex'
import { calculateRosterPrice } from '../../shared/pricing'
import { unitBattleDetailsIn } from '../../shared/unitBattleDetails'
import { vsCurrentOf } from '../../shared/vsCurrent'
import { vsTransportsIndex } from '../../shared/vsDataAttachments'
import { vsRosterData, vsRosterDefinitions } from '../../shared/vsDataLegality'
import { vsProfilesIndex } from '../../shared/vsDataProfiles'
import { bookOf, system } from '../../server/catalogue.fixtures'

// A unit only VS Data defines, shaped as the pinned release's Orks Squiggoth is: a Legends TRANSPORT whose record links no
// Transport ability, with an 18-wound profile and a capacity of 10, or 6 with its kannon.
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
// What the server's loader reads beside the roster data (`vsProfilesIn`).
const vsProfiles = {
  ...vsProfilesIndex(vsRosterDefinitions(vsRoster), {}, null, [], () => undefined),
  transports: vsTransportsIndex(vsRosterDefinitions(vsRoster), {}, null),
}
const online = { ...bookOf({}), vsRoster, vs: vsCurrentOf(vsRoster, 'mfm-1-6'), vsProfiles } as unknown as LoadedCatalogue
// The same data as a device downloads and builds it for an offline battle (`localConstruction`).
const empty = { factions: new Map(), detachmentRules: new Map(), enhancements: new Map(), stratagemTexts: new Map(), armyRules: new Map() }
const offline = buildConstruction(
  {
    version: 1,
    revision: 'test',
    files: [system, { catalogue: { id: 'cat', name: 'Test catalogue' } }],
    datacards: packRuntimeData({ ...empty, constructionDetachments: new Map() }),
    mfm: null,
    rules: packRuntimeData({}),
    vsRoster: packRuntimeData(vsRoster),
    vsProfiles: packRuntimeData(vsProfiles),
  } as never,
  { editions: [{ base: true, version: 1, revision: 'test', edition: { id: 'mfm-1-6', name: 'MFM 1.6', status: 'released' } }] } as never,
).catalogue

/** The Squiggoth as a battle freezes it from a list fielding it, as `frozenRoster` and the device's attach do. */
const fielded = (loaded: LoadedCatalogue) => {
  const list = {
    catalogueId: 'cat',
    detachmentIds: [] as string[],
    disposition: null,
    limit: 2000,
    waivedRules: ['warlord' as const],
    picks: [{ entryId: 'vs:orks.squiggoth', vs: { models: { 'orks.squiggoth.squiggoth': 1 }, options: {} } }],
  }
  const priced = calculateRosterPrice({ ...list, units: list.picks }, loaded, null)!
  const details = unitBattleDetailsIn(
    loaded,
    list.catalogueId,
    list.picks.map((pick) => pick.entryId),
  )
  const unit = rosterSnapshot({ id: 'list', name: 'Army', ...list }, priced, details).built!.units[0]
  return {
    wounds: unit?.wounds,
    carries: unit?.transportCapacity && [unit.transportCapacity.main, ...unit.transportCapacity.conditions],
  }
}

it('freezes a VS-only transport whose record links no Transport ability with its wounds and capacity, online, offline and by roster data alone', () => {
  const frozen = {
    wounds: 18,
    carries: [
      { capacity: 10, carries: 'ORKS INFANTRY' },
      { capacity: 6, carries: 'ORKS INFANTRY', wargear: 'Kannon' },
    ],
  }
  // A catalogue without the current rules version's read model (`vs`) still finds the unit and its profiles by the roster
  // data alone, as a download built before it carried one does.
  const [rosterOnly] = unitBattleDetailsIn({ ...online, vs: undefined } as LoadedCatalogue, 'cat', ['vs:orks.squiggoth'])
  expect({
    online: fielded(online),
    offline: fielded(offline),
    rosterOnly: {
      wounds: rosterOnly?.wounds,
      carries: rosterOnly?.transportCapacity && [rosterOnly.transportCapacity.main, ...rosterOnly.transportCapacity.conditions],
    },
  }).toEqual({ online: frozen, offline: frozen, rosterOnly: frozen })
})
