import fs from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'
import { loadWargear } from '../src/core/transport'
import type { TransportCapacity } from '../src/core/vsDataConstruction'
import { datasheetIn, unitBattleDetailsIn as catalogueBattleDetailsIn } from '../src/shared/catalogue'
import { unitIdsIn } from '../src/shared/cataloguePicker'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { unitBattleDetailsIn } from '../src/shared/unitBattleDetails'
import { vsDefinitionsOf } from '../src/shared/vsDataBuild'
import { vsRosterDefinitions, type VsRosterData } from '../src/shared/vsDataLegality'
import { inBook } from '../src/shared/vsDataPoints'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

const read = fs.existsSync(path.join(directory, 'definitions')) ? sharedSnapshot(directory).catalogue : null

let paired: {
  catalogueId: string
  details: ReturnType<typeof unitBattleDetailsIn>[number]
  catalogue?: ReturnType<typeof catalogueBattleDetailsIn>[number]
}[]
/** Every datasheet's details from both readers, read once. */
const pairs = () =>
  (paired ??= read!.factions.flatMap((faction) => {
    const entries = unitIdsIn(read!, faction.id, { nonMatchedPlay: true })
    const catalogue = new Map(catalogueBattleDetailsIn(read!, faction.id, entries).map((details) => [details.entryId, details]))
    return unitBattleDetailsIn(read!, faction.id, entries).map((details) => ({
      catalogueId: faction.id,
      details,
      catalogue: catalogue.get(details.entryId),
    }))
  }))

/** `loaded` as a VS Data release would load it that links no unit's Transport ability, with `construction` changed. */
function unlinked(loaded: LoadedCatalogue, construction = loaded.vsRoster!.construction): LoadedCatalogue {
  const abilities = loaded.vsRoster!.abilities!
  const names = Object.fromEntries(Object.entries(abilities.names).filter(([, name]) => name.toLowerCase() !== 'transport'))
  const vsRoster: VsRosterData = { ...loaded.vsRoster!, construction, abilities: { ...abilities, names } }
  return { ...loaded, vsRoster, vs: loaded.vs && { ...loaded.vs, definitions: vsRosterDefinitions(vsRoster) } }
}

it.skipIf(!read)(
  'gives every datasheet the wounds and transport capacity the catalogue gives it, but the three units ruled to take VS Data’s wounds',
  () => {
    const differing = pairs().flatMap(({ details: { transportAbility, ...details }, catalogue }) => {
      // A unit only VS Data defines has no catalogue datasheet to compare: its details are VS Data's alone.
      if (!read!.index.definitions.has(details.entryId)) return []
      const { transportRule: _rule, ...printed } = catalogue ?? { entryId: '' }
      return JSON.stringify(details) === JSON.stringify(transportAbility ? printed : catalogue)
        ? []
        : [`${read!.index.definitions.get(details.entryId)?.name} ${details.wounds}W`]
    })
    // Ruled: each prints one value per model, where the catalogue adds Sir Hekhtur or a storm-shield Terminator. The
    // Deathwatch book's Corvus Blackstar carries its own book's VS Data record's capacity, not the datasheet's (#2801).
    expect([...new Set(differing)].toSorted()).toEqual([
      'Canis Rex 26W',
      'Corvus Blackstar 14W',
      'Terminator Assault Squad 3W',
      'Wolf Guard Terminators 3W',
    ])
  },
  120_000,
)

it.skipIf(!read)(
  'freezes a Chaos Rhino’s Transport ability in place of its printed rule',
  () => {
    const rhino = pairs().find(({ details }) => details.entryId === 'bd1-b506-69be-d983')?.details
    expect(read!.vsRoster?.abilities?.names[rhino?.transportAbility ?? '']?.toLowerCase()).toBe('transport')
  },
  120_000,
)

it.skipIf(!read)('freezes the Wave Serpent capacity VS Data records, with its VS Data Transport ability', () => {
  const [aeldari, serpent] = ['34a5-8c7e-f468-82d1', 'c302-5769-871e-853b']
  const unit = read!.vs!.saved.unit(aeldari, serpent)!
  // Earlier VS Data releases recorded this capacity as a gap; MFM 1.7's record carries any AELDARI INFANTRY.
  expect(vsDefinitionsOf(read!)?.get('transport-profile', unit)?.data.gaps ?? []).toEqual([])
  const [details] = unitBattleDetailsIn(read!, aeldari, [serpent])
  expect(details?.transportCapacity?.main).toEqual({ capacity: 12, carries: 'AELDARI INFANTRY' })
  expect(read!.vsRoster?.abilities?.names[details?.transportAbility ?? '']?.toLowerCase()).toBe('transport')
})

it.skipIf(!read)(
  'freezes VS Data’s wounds and capacity for a transport whose Transport ability VS Data links none of, with no printed rule',
  () => {
    const without = unlinked(read!)
    const transports = pairs().filter(({ details }) => details.transportCapacity)
    const key = (catalogueId: string, entryId: string) => `${read!.index.definitions.get(entryId)?.name ?? entryId} (${catalogueId})`
    const frozen = transports.map(({ catalogueId, details: { entryId } }) => [
      key(catalogueId, entryId),
      unitBattleDetailsIn(without, catalogueId, [entryId])[0],
    ])
    // The same wounds, as one value or none for mixed lines, and the capacity of the unit its own book names, as the
    // Deathwatch Corvus Blackstar's is where the catalogue's reading carries another book's; no printed card's rule
    // stands for the summary, as none does for a unit only VS Data defines.
    const expected = transports.map(({ catalogueId, details: { transportAbility: _ability, transportRule: _rule, ...linked } }) => [
      key(catalogueId, linked.entryId),
      linked,
    ])
    expect(Object.fromEntries(frozen)).toEqual(Object.fromEntries(expected))
    // Every unit only VS Data defines that carries TRANSPORT freezes a capacity, though its record links no Transport ability.
    const vsOnly = transports.filter(({ details }) => details.entryId.startsWith('vs:'))
    const definitions = vsDefinitionsOf(read!)
    const vsTransports = new Set(
      pairs().flatMap(({ details: { entryId } }) =>
        entryId.startsWith('vs:') && definitions?.get('unit', entryId.slice(3))?.data.keywords?.includes('TRANSPORT') ? [entryId] : [],
      ),
    )
    expect(vsOnly.length).toBeGreaterThan(0)
    expect(new Set(vsOnly.map(({ details }) => details.entryId))).toEqual(vsTransports)
  },
  120_000,
)

it.skipIf(!read)(
  'freezes VS Data’s own capacity for a transport whose Transport ability VS Data links none of, never a printed card’s wargear loads',
  () => {
    const tau = 'd81a-61dd-6d27-a3ce'
    const shieldline = 'ccdd-dd99-2db3-bcad'
    const { definitions } = read!.vsRoster!.construction
    const profiles = definitions['transport-profile']!
    const profile = profiles['tau-empire.tidewall-shieldline']!
    const { whenEquipped: _platform, ...capacity } = profile.data.capacity as TransportCapacity
    // VS Data's capacity without the defence platform's load, which the printed rule gives.
    const uncovered = unlinked(read!, {
      ...read!.vsRoster!.construction,
      definitions: {
        ...definitions,
        'transport-profile': {
          ...profiles,
          'tau-empire.tidewall-shieldline': { ...profile, data: { ...profile.data, capacity } },
        },
      },
    })
    expect(catalogueBattleDetailsIn(uncovered, tau, [shieldline])[0]?.transportCapacity?.conditions).toEqual([])
    const [frozen] = unitBattleDetailsIn(uncovered, tau, [shieldline])
    expect(frozen?.transportCapacity?.conditions).toEqual([])
    expect(frozen?.transportRule).toBeUndefined()
    // VS Data's own load for the platform stands, with no Transport ability linked.
    expect(unitBattleDetailsIn(unlinked(read!), tau, [shieldline])[0]?.transportCapacity?.conditions).toHaveLength(1)
  },
  120_000,
)

it.skipIf(!read)(
  'freezes a shared transport’s own book’s VS Data capacity whatever loads the defining book’s VS Data record adds',
  () => {
    // The Deathwatch Corvus Blackstar: VS Data's unit in the fielding book is not the one the defining book's reading carries.
    const name = (entryId: string) => read!.index.definitions.get(entryId)?.name
    const shared = pairs().find(
      ({ details, catalogue }) =>
        name(details.entryId) === 'Corvus Blackstar' &&
        JSON.stringify(details.transportCapacity) !== JSON.stringify(catalogue?.transportCapacity),
    )!
    const {
      catalogueId,
      details: { entryId },
    } = shared
    const ownerUnit = read!.vs!.saved.unit(read!.index.catalogueOf.get(entryId) ?? catalogueId, entryId)!
    const { definitions } = read!.vsRoster!.construction
    const profiles = definitions['transport-profile']!
    const profile = profiles[ownerUnit]!
    const capacity = profile.data.capacity as TransportCapacity
    const own = unitBattleDetailsIn(unlinked(read!), catalogueId, [entryId])[0]!.transportCapacity!
    // A load the defining book's record alone gives, for wargear neither the fielding book's capacity nor the printed rule loads.
    const covered = new Set([...own.conditions, ...(shared.catalogue?.transportCapacity?.conditions ?? [])].map(loadWargear))
    const [wargear, { name: wargearName }] = Object.entries(definitions.wargear!).find(
      ([, { name: piece }]) => !covered.has(loadWargear({ wargear: piece })),
    )!
    const changed = unlinked(read!, {
      ...read!.vsRoster!.construction,
      definitions: {
        ...definitions,
        'transport-profile': {
          ...profiles,
          [ownerUnit]: {
            ...profile,
            data: { ...profile.data, capacity: { ...capacity, whenEquipped: [{ wargear, pool: capacity.loads[0]![0]! }] } },
          },
        },
      },
    })
    const added = loadWargear({ wargear: wargearName })
    expect(catalogueBattleDetailsIn(changed, catalogueId, [entryId])[0]?.transportCapacity?.conditions.map(loadWargear)).toContain(added)
    expect(unitBattleDetailsIn(changed, catalogueId, [entryId])[0]?.transportCapacity).toEqual(own)
  },
  120_000,
)

it.skipIf(!read)(
  'names every Firing Deck a datasheet prints with the number its VS Data transport profile gives it',
  () => {
    const definitions = vsDefinitionsOf(read!)
    const differing = pairs().flatMap(({ catalogueId, details: { entryId } }) => {
      const unit = inBook(read!.vsRoster?.units, catalogueId, entryId)
      const deck = unit && definitions?.get('transport-profile', unit)?.data.firingDeck
      if (deck === undefined) return []
      const sheet = datasheetIn(read!, catalogueId, entryId)
      return (sheet?.abilities ?? [])
        .filter(({ name }) => /^firing deck \d+$/i.test(name.trim()) && name.trim() !== `Firing Deck ${deck}`)
        .map(({ name }) => `${sheet!.name}: ${name.trim()}, not ${deck}`)
    })
    // The Doomhammer prints Firing Deck 6 and the Fortress of Redemption 15, where VS Data numbers them 12 and 20 (#2867).
    expect([...new Set(differing)]).toEqual([])
  },
  120_000,
)
