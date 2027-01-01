import { expect, it } from 'vitest'
import type { TransportCapacity } from '../src/core/vsDataConstruction'
import { unitIdsIn } from '../src/shared/cataloguePicker'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { unitBattleDetailsIn } from '../src/shared/unitBattleDetails'
import { vsDefinitionsOf } from '../src/shared/vsDataBuild'
import { vsRosterDefinitions, type VsRosterData } from '../src/shared/vsDataLegality'
import { inBook } from '../src/shared/vsDataPoints'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { holdsVsData, referencePage } from './lib/vsSnapshotPicks'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

const snapshot = holdsVsData(directory) ? sharedSnapshot(directory) : null
const read = snapshot?.catalogue ?? null

let offered: { catalogueId: string; entryIds: string[] }[]
/** Every datasheet each book offers, Legends and Crucible units too, read once. */
const books = () =>
  (offered ??= read!.factions.map((faction) => ({
    catalogueId: faction.id,
    entryIds: unitIdsIn(read!, faction.id, { nonMatchedPlay: true }),
  })))

let paired: { catalogueId: string; details: ReturnType<typeof unitBattleDetailsIn>[number] }[]
/** Every datasheet's details, read once. */
const pairs = () =>
  (paired ??= books().flatMap(({ catalogueId, entryIds }) =>
    unitBattleDetailsIn(read!, catalogueId, entryIds).map((details) => ({ catalogueId, details })),
  ))

/** `loaded` as a VS Data release would load it that links no unit's Transport ability, with `construction` changed. */
function unlinked(loaded: LoadedCatalogue, construction = loaded.vsRoster!.construction): LoadedCatalogue {
  const abilities = loaded.vsRoster!.abilities!
  const names = Object.fromEntries(Object.entries(abilities.names).filter(([, name]) => name.toLowerCase() !== 'transport'))
  // Transport profiles can link the cards for capacity and model splitting directly.
  const profiles = Object.fromEntries(
    Object.entries(construction.definitions['transport-profile'] ?? {}).map(([id, profile]) => {
      const { capacityAbility: _capacity, splitAbility: _split, ...data } = profile.data
      return [id, { ...profile, data }]
    }),
  )
  const vsRoster: VsRosterData = {
    ...loaded.vsRoster!,
    construction: { ...construction, definitions: { ...construction.definitions, 'transport-profile': profiles } },
    abilities: { ...abilities, names },
  }
  return { ...loaded, vsRoster, vs: loaded.vs && { ...loaded.vs, definitions: vsRosterDefinitions(vsRoster) } }
}

it.skipIf(!read)(
  'freezes details for every datasheet a book offers, a Legends transport’s capacity too',
  () => {
    // The profiles index keys only the units a catalogue datasheet joined, so with no tree a Legends unit froze nothing.
    const frozen = new Set(pairs().map(({ catalogueId, details }) => `${catalogueId}/${details.entryId}`))
    const missing = books().flatMap(({ catalogueId, entryIds }) => entryIds.filter((entryId) => !frozen.has(`${catalogueId}/${entryId}`)))
    expect(missing).toEqual([])
    const definitions = vsDefinitionsOf(read!)
    const legendsTransports = pairs().filter(({ catalogueId, details: { entryId } }) => {
      const unit = inBook(read!.vsRoster?.units, catalogueId, entryId)
      return unit && definitions?.get('unit', unit)?.data.legends && definitions.get('transport-profile', unit)?.data.capacity
    })
    expect(legendsTransports.length).toBeGreaterThan(0)
    expect(legendsTransports.filter(({ details }) => !details.transportCapacity)).toEqual([])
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
  const profile = vsDefinitionsOf(read!)?.get('transport-profile', unit)?.data
  // Earlier VS Data releases recorded this capacity as a gap; MFM 1.7's record carries any AELDARI INFANTRY.
  expect(profile?.gaps ?? []).toEqual([])
  const [details] = unitBattleDetailsIn(read!, aeldari, [serpent])
  const selectorTerms = profile?.capacity?.loads[0]?.[0]?.selectorTerms
  expect(details?.transportCapacity?.main).toEqual({
    capacity: 12,
    carries: 'AELDARI INFANTRY',
    ...(selectorTerms ? { selectorTerms: [['AELDARI', 'INFANTRY']] } : {}),
  })
  expect(read!.vsRoster?.abilities?.names[details?.transportAbility ?? '']?.toLowerCase()).toBe('transport')
})

it.skipIf(!read)(
  'freezes VS Data’s wounds and capacity for a transport whose Transport ability VS Data links none of, with no printed rule',
  () => {
    const without = unlinked(read!)
    const transports = pairs().filter(({ details }) => details.transportCapacity)
    const key = (catalogueId: string, entryId: string) => `${entryId} (${catalogueId})`
    const frozen = transports.map(({ catalogueId, details: { entryId } }) => [
      key(catalogueId, entryId),
      unitBattleDetailsIn(without, catalogueId, [entryId])[0],
    ])
    // The same wounds, as one value or none for mixed lines, and the capacity of the unit its own book names; no printed
    // card's rule stands for the summary, as none does for a unit only VS Data defines. The units a transport splits are its
    // Transport ability's, so they go with it.
    const expected = transports.map(({ catalogueId, details: { transportAbility: _ability, splitsUnit: _splits, ...linked } }) => [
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
    // VS Data's capacity without the defence platform's load: no printed rule adds it back.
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
    const [frozen] = unitBattleDetailsIn(uncovered, tau, [shieldline])
    expect(frozen?.transportCapacity?.conditions).toEqual([])
    // VS Data's own load for the platform stands, with no Transport ability linked.
    expect(unitBattleDetailsIn(unlinked(read!), tau, [shieldline])[0]?.transportCapacity?.conditions).toHaveLength(1)
  },
  120_000,
)

it.skipIf(!read)(
  'freezes a shared transport’s own book’s VS Data capacity whatever loads another book’s VS Data record adds',
  () => {
    // The Corvus Blackstar: the Deathwatch book fields its datasheet as its own VS Data unit, other books as the Agents' one.
    const unitOf = (catalogueId: string, entryId: string) => read!.vs!.saved.unit(catalogueId, entryId)
    const [fielding, other] = pairs()
      .filter(({ details }) => details.transportCapacity)
      .flatMap((pair) => {
        const shared = pairs().find(
          ({ catalogueId, details }) =>
            details.entryId === pair.details.entryId &&
            details.transportCapacity &&
            unitOf(catalogueId, details.entryId) !== unitOf(pair.catalogueId, pair.details.entryId),
        )
        return shared ? [[pair, shared] as const] : []
      })[0]!
    const { entryId } = fielding.details
    const otherUnit = unitOf(other.catalogueId, entryId)!
    const { definitions } = read!.vsRoster!.construction
    const profiles = definitions['transport-profile']!
    const profile = profiles[otherUnit]!
    const capacity = profile.data.capacity as TransportCapacity
    const own = unitBattleDetailsIn(unlinked(read!), fielding.catalogueId, [entryId])[0]!.transportCapacity!
    // A load the other book's record alone gives, for wargear neither book's capacity loads.
    const covered = new Set([...own.conditions, ...other.details.transportCapacity!.conditions].map(({ equipment }) => equipment?.id))
    const wargear = Object.keys(definitions.wargear!).find((id) => !covered.has(id))!
    const changed = unlinked(read!, {
      ...read!.vsRoster!.construction,
      definitions: {
        ...definitions,
        'transport-profile': {
          ...profiles,
          [otherUnit]: {
            ...profile,
            data: { ...profile.data, capacity: { ...capacity, whenEquipped: [{ wargear, pool: capacity.loads[0]![0]! }] } },
          },
        },
      },
    })
    expect(unitBattleDetailsIn(changed, other.catalogueId, [entryId])[0]?.transportCapacity?.conditions).toContainEqual(
      expect.objectContaining({ equipment: { kind: 'wargear', id: wargear } }),
    )
    expect(unitBattleDetailsIn(changed, fielding.catalogueId, [entryId])[0]?.transportCapacity).toEqual(own)
  },
  120_000,
)

it.skipIf(!read)(
  'names every Firing Deck a datasheet prints with the number its VS Data transport profile gives it',
  () => {
    const definitions = vsDefinitionsOf(read!)
    const sheets = pairs().flatMap(({ catalogueId, details: { entryId } }) => {
      const unit = inBook(read!.vsRoster?.units, catalogueId, entryId)
      const deck = unit && definitions?.get('transport-profile', unit)?.data.firingDeck
      const sheet = deck === undefined ? null : referencePage(read!, snapshot!.rules, catalogueId, entryId)
      return sheet ? [{ sheet, deck: deck! }] : []
    })
    const differing = sheets.flatMap(({ sheet, deck }) => {
      const decks = sheet.abilities.filter(({ name }) => /^firing deck \d+$/i.test(name.trim()))
      return decks.length === 1 && decks[0]!.name.trim() === `Firing Deck ${deck}`
        ? []
        : [`${sheet.name}: ${decks.map(({ name }) => name.trim()).join(', ')}, not ${deck}`]
    })
    expect(sheets.length).toBeGreaterThan(0)
    // VS Data's records print Firing Deck 6 on the Doomhammer and 15 on the Fortress of Redemption, where their transport
    // profiles number them 12 and 20 (#2867): each page states the profile's number, once.
    expect([...new Set(differing)]).toEqual([])
  },
  120_000,
)
