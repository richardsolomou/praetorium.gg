import fs from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'
import { loadWargear } from '../src/core/transport'
import type { TransportCapacity } from '../src/core/vsDataConstruction'
import { unitBattleDetailsIn as catalogueBattleDetailsIn } from '../src/shared/catalogue'
import { unitIdsIn } from '../src/shared/cataloguePicker'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { unitBattleDetailsIn } from '../src/shared/unitBattleDetails'
import { vsDefinitionsOf } from '../src/shared/vsDataBuild'
import { vsRosterDefinitions, type VsRosterData } from '../src/shared/vsDataLegality'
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

it.skipIf(!read)(
  'freezes VS Data’s wounds and capacity for a transport whose Transport ability VS Data links none of, with the printed rule',
  () => {
    const without = unlinked(read!)
    const transports = pairs().filter(({ details }) => details.transportCapacity)
    const key = (catalogueId: string, entryId: string) => `${read!.index.definitions.get(entryId)?.name ?? entryId} (${catalogueId})`
    const frozen = transports.map(({ catalogueId, details: { entryId } }) => [
      key(catalogueId, entryId),
      unitBattleDetailsIn(without, catalogueId, [entryId])[0],
    ])
    // The same wounds, as one value or none for mixed lines, and the capacity of the unit its own book names, as the
    // Deathwatch Corvus Blackstar's is where the catalogue's reading carries another book's; the printed rule stands for
    // the summary, as it does in battles fielded before (`transportRule`). A unit only VS Data defines prints none.
    const expected = transports.map(({ catalogueId, details: { transportAbility: _ability, ...linked }, catalogue }) => [
      key(catalogueId, linked.entryId),
      catalogue?.transportRule ? { ...linked, transportRule: catalogue.transportRule } : linked,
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
  'adds to VS Data’s capacity each load the printed rule gives wargear that VS Data’s capacity has none for',
  () => {
    const tau = 'd81a-61dd-6d27-a3ce'
    const shieldline = 'ccdd-dd99-2db3-bcad'
    const { definitions } = read!.vsRoster!.construction
    const profiles = definitions['transport-profile']!
    const profile = profiles['tau-empire.tidewall-shieldline']!
    const { whenEquipped: platform, ...capacity } = profile.data.capacity as TransportCapacity
    const withCapacity = (changed: TransportCapacity) =>
      unlinked(read!, {
        ...read!.vsRoster!.construction,
        definitions: {
          ...definitions,
          'transport-profile': {
            ...profiles,
            'tau-empire.tidewall-shieldline': { ...profile, data: { ...profile.data, capacity: changed } },
          },
        },
      })
    // VS Data's capacity without the defence platform's load, which the printed rule gives.
    const uncovered = withCapacity(capacity)
    const [catalogue] = catalogueBattleDetailsIn(uncovered, tau, [shieldline])
    expect(catalogue?.transportCapacity?.conditions).toHaveLength(1)
    expect(unitBattleDetailsIn(uncovered, tau, [shieldline])).toEqual([catalogue])
    // VS Data's capacity with a load for other wargear only takes the printed platform load it lacks beside its own, as the
    // catalogue's reading does, as a frozen capacity's missing load would leave the platform carrying the default. VS Data
    // hangs a load on wargear or on a model, as it does the platform's.
    const [load] = platform!
    const named = (name: string) => loadWargear({ wargear: name })
    const platformName = named((load!.wargear ? definitions.wargear : definitions.model)![load!.wargear ?? load!.model]!.name)
    const [other, { name: otherName }] = Object.entries(definitions.wargear!).find(([, { name }]) => named(name) !== platformName)!
    const partial = withCapacity({ ...capacity, whenEquipped: [{ wargear: other, pool: load!.pool }] })
    const [frozen] = unitBattleDetailsIn(partial, tau, [shieldline])
    expect(frozen).toEqual(catalogueBattleDetailsIn(partial, tau, [shieldline])[0])
    expect(frozen?.transportCapacity?.conditions.map(loadWargear)).toEqual([named(otherName), platformName])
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
