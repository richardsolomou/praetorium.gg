import { describe, expect, it } from 'vitest'
import type { RosterPick, VsPick } from '../core/roster'
import { calculateRosterPrice } from '../shared/pricing'
import { rosterLoadoutDatasheets } from '../shared/rosterReads'
import { vsRosterDefinitions } from '../shared/vsDataLegality'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import { vsProfilesIndex } from '../shared/vsDataProfiles'
import { gladiusList, gladiusTaskForce, intercessorSquad, spaceMarines, vsOnlyCatalogue, vsOnlyLoaded } from './vsOnly.fixtures'

const record = (name: string, data: Record<string, unknown> = {}) => ({ name, data: { formatVersion: 2, ...data } })
const captain = 'space-marines.captain-in-gravis-armour'
const enhancement = (name: string) => `${gladiusTaskForce.id}.${name}`
const [adept, armour, laurels] = [enhancement('adept-of-the-codex'), enhancement('artificer-armour'), enhancement('laurels-of-triumph')]

/** The seed with a Captain in Gravis Armour and three of the Gladius Task Force's Enhancements, priced as the release prices them. */
const loaded = vsOnlyCatalogue(
  vsOnlyLoaded({
    definitions: {
      unit: {
        [captain]: record('Captain in Gravis Armour', {
          faction: spaceMarines.faction,
          coreAbilities: [],
          factionKeywords: ['ADEPTUS ASTARTES'],
          keywords: ['CHARACTER', 'IMPERIUM', 'INFANTRY', 'GRAVIS', 'ADEPTUS ASTARTES', 'CAPTAIN'],
          sizes: [1],
        }),
      },
      model: { [`${captain}.captain`]: record('Captain in Gravis Armour', { unit: captain, min: 1, max: 1, wargear: {} }) },
      enhancement: Object.fromEntries(
        [
          [adept, 'Adept of the Codex', { keywords: ['CAPTAIN'] }],
          [armour, 'Artificer Armour', { factionKeywords: ['ADEPTUS ASTARTES'] }],
          [laurels, 'Laurels of Triumph', { keywords: ['CHARACTER'] }],
        ].map(([id, name, admits]) => [
          id,
          record(name as string, { detachment: gladiusTaskForce.id, type: 'model', eligibility: { anyOf: [admits] } }),
        ]),
      ),
    },
    factions: [
      {
        id: spaceMarines.faction,
        detachments: [
          {
            id: gladiusTaskForce.id,
            dp: 3,
            enhancements: [
              { id: adept, points: 20 },
              { id: armour, points: 15 },
              { id: laurels, points: 20 },
            ],
          },
        ],
        units: [{ id: captain, name: 'Captain in Gravis Armour', tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 90 }] }] }],
      },
    ],
  }),
)

/** The saved datasheet entry the frozen maps read as the Captain. */
const captainEntry = '152d-fdb1-dfcd-2251'

/** A list of picks as the builder first adds them, each with `held` on top, priced and checked as the list is. */
function listed(picks: { entryId: string; held?: Partial<VsPick> }[], limit: number = gladiusList.limit) {
  const list = { ...gladiusList, limit }
  const units: RosterPick[] = picks.map(({ entryId, held }) => ({ entryId, vs: { ...vsFirstPickOf(loaded, list, entryId)!, ...held } }))
  const priced = calculateRosterPrice({ ...list, detachmentIds: [...list.detachmentIds], disposition: null, units }, loaded, null)!
  return { ...priced, problems: priced.errors.map((error) => `${error.entryName}: ${error.message}`) }
}
const warlord = { warlord: `${captain}.captain` }

describe('a list of VS picks with no BSData definitions', () => {
  it('shelves each unit by its keywords', () => {
    const { units } = listed([{ entryId: intercessorSquad.entryId }, { entryId: captainEntry, held: warlord }])
    expect(units.map((unit) => unit.group)).toEqual(['battleline', 'character'])
  })

  it('prices a Captain with an Enhancement, and asks for the Warlord once', () => {
    expect(listed([{ entryId: captainEntry }]).problems).toEqual(['Army: needs a Warlord'])
    const { points, problems } = listed([{ entryId: captainEntry, held: { ...warlord, enhancement: adept } }])
    expect({ points, problems }).toEqual({ points: 110, problems: [] })
  })

  it('refuses a second Warlord, an Enhancement taken twice and Enhancements past the battle size’s', () => {
    const second = listed([
      { entryId: captainEntry, held: warlord },
      { entryId: captainEntry, held: warlord },
    ])
    expect(second.problems).toEqual(['Army: needs exactly 1 Warlord, has 2'])
    const twice = listed([
      { entryId: captainEntry, held: { ...warlord, enhancement: armour } },
      { entryId: captainEntry, held: { enhancement: armour } },
    ])
    expect(twice.problems).toEqual(['Captain in Gravis Armour: Artificer Armour is taken at most once'])
    const incursion = listed(
      [
        { entryId: captainEntry, held: { ...warlord, enhancement: adept } },
        { entryId: captainEntry, held: { enhancement: armour } },
        { entryId: captainEntry, held: { enhancement: laurels } },
      ],
      1000,
    )
    expect(incursion.problems).toContain('Captain in Gravis Armour: a roster takes at most 2 enhancements')
  })
})

describe('a VS pick kept in the release it was saved in', () => {
  // An earlier release fielded the squad with a Veteran Intercessor the current one no longer has, a CHARACTER model.
  const veteran = `${intercessorSquad.unit}.veteran-intercessor`
  const earlier = vsOnlyLoaded({
    definitions: {
      model: {
        [veteran]: record('Veteran Intercessor', { unit: intercessorSquad.unit, min: 0, max: 4, wargear: {}, keywords: ['CHARACTER'] }),
      },
    },
  })
  const current = vsOnlyCatalogue()
  const kept = { ...current, vsRosterIn: (version: string) => (version === 'earlier' ? (earlier.vsRoster ?? null) : null) }

  it('is shelved by that release, where its models make it a Character’s, not by the current one’s Battleline', () => {
    const pick: RosterPick = {
      entryId: intercessorSquad.entryId,
      rulesVersion: 'earlier',
      vs: { models: { [intercessorSquad.sergeant]: 1, [veteran]: 4 }, options: {} },
    }
    const list = { ...gladiusList, detachmentIds: [...gladiusList.detachmentIds], disposition: null }
    const { units } = calculateRosterPrice({ ...list, units: [pick] }, kept, null)!
    expect(units.map((unit) => [unit.name, unit.group])).toEqual([['Intercessor Squad', 'character']])
  })
})

describe('the builder’s loadout of a VS pick with no catalogue tree', () => {
  const squad = intercessorSquad.unit
  const stats = { movement: 6, toughness: 4, save: 3, wounds: 2, leadership: 6, objectiveControl: 2 }
  const gun = { range: 24, attacks: 2, skill: 3, strength: 4, armourPenetration: -1, damage: 1 }
  const weapon = (unit: string, wargear: string, name: string, melee = false) =>
    record(name, { unit, wargear, ...gun, ...(melee ? { range: 'melee' } : {}) })
  // A unit only VS Data defines in the list's own book, and one in another book a list takes as an ally.
  const veteran = 'space-marines.vs-only-veteran'
  const knights = { catalogueId: '25dd-7aa0-6bf4-f2d5', faction: 'imperial-knights' } as const
  const armiger = 'imperial-knights.vs-only-armiger'
  const sole = (unit: string, name: string, wargear: string) => ({
    unit: { [unit]: record(name, { faction: unit.slice(0, unit.indexOf('.')), coreAbilities: [], keywords: ['VEHICLE'], sizes: [1] }) },
    model: { [`${unit}.model`]: record(name, { unit, min: 1, max: 1, wargear: { [`${unit}.${wargear}`]: 1 } }) },
  })
  const released = vsOnlyLoaded({
    definitions: {
      faction: { [knights.faction]: record('Imperial Knights') },
      unit: { ...sole(veteran, 'Test Veteran', 'gun').unit, ...sole(armiger, 'Test Armiger', 'cannon').unit },
      model: { ...sole(veteran, 'Test Veteran', 'gun').model, ...sole(armiger, 'Test Armiger', 'cannon').model },
      wargear: { [`${veteran}.gun`]: record('Test Gun'), [`${armiger}.cannon`]: record('Test Cannon') },
      'unit-profile': { [`${squad}.line`]: record('Intercessor Squad', { unit: squad, ...stats }) },
      'weapon-profile': {
        [`${squad}.bolt-rifle`]: weapon(squad, `${squad}.bolt-rifle`, 'Bolt Rifle'),
        [`${squad}.chainsword`]: weapon(squad, `${squad}.chainsword`, 'Chainsword', true),
        [`${squad}.grenade-launcher`]: weapon(squad, intercessorSquad.grenadeLauncher, 'Grenade Launcher'),
        [`${veteran}.gun`]: weapon(veteran, `${veteran}.gun`, 'Test Gun'),
        [`${armiger}.cannon`]: weapon(armiger, `${armiger}.cannon`, 'Test Cannon'),
      },
    },
    factions: [
      {
        id: spaceMarines.faction,
        detachments: [],
        units: [{ id: veteran, name: 'Test Veteran', tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 50 }] }] }],
      },
      {
        id: knights.faction,
        detachments: [],
        units: [{ id: armiger, name: 'Test Armiger', tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 140 }] }] }],
      },
    ],
  })
  // VS Data's stat lines by its own unit IDs, as the release loader indexes every unit it prices.
  const read = {
    ...vsOnlyCatalogue(released),
    vsProfiles: vsProfilesIndex(vsRosterDefinitions(released.vsRoster!), {}, null, [], () => undefined),
  }
  const list = { catalogueId: spaceMarines.catalogueId, detachmentIds: [...gladiusList.detachmentIds] }
  const picked = (entryId: string, book = list.catalogueId): RosterPick => ({
    entryId,
    ...(book === list.catalogueId ? {} : { catalogueId: book }),
    vs: vsFirstPickOf(read, { ...list, catalogueId: book }, entryId)!,
  })
  // The Sergeant's Bolt Rifle swapped for a Chainsword.
  const swapped: RosterPick = {
    entryId: intercessorSquad.entryId,
    vs: {
      ...picked(intercessorSquad.entryId).vs!,
      options: { [`${squad}.intercessor-sergeant-bolt-rifle`]: { [`${squad}.chainsword`]: 1 } },
    },
  }
  const picks = [swapped, picked(`vs:${veteran}`), picked(`vs:${armiger}`, knights.catalogueId)]
  const weapons = (sheet: { profiles: { name: string; type: string; count?: number }[] } | null | undefined) =>
    (sheet?.profiles ?? [])
      .filter((profile) => profile.type !== 'Unit')
      .toSorted((left, right) => left.name.localeCompare(right.name))
      .map((profile) => [profile.name, profile.count ?? null])
  const loadout = (pickIndex: number, book = list.catalogueId) =>
    rosterLoadoutDatasheets(
      read,
      {
        ...list,
        catalogueId: book,
        ...(book === list.catalogueId ? {} : { listCatalogueId: list.catalogueId }),
        entryId: picks[pickIndex]!.entryId,
        picks,
        pickIndex,
      },
      null,
    )

  it('reads a frozen entry the catalogue no longer defines: the swap it carries, and every weapon it is offered', () => {
    const sheets = loadout(0)
    expect({
      selected: weapons(sheets.selected),
      available: weapons(sheets.available),
      lines: sheets.selected?.profiles.filter((profile) => profile.type === 'Unit').map((profile) => profile.name),
      // Every model stands on the squad's one line.
      standing: sheets.carriers.map((carrier) => carrier.modelProfileIds),
    }).toEqual({
      selected: [
        ['Bolt Rifle', 4],
        ['Chainsword', 1],
      ],
      available: [
        ['Bolt Rifle', null],
        ['Chainsword', null],
        ['Grenade Launcher', null],
      ],
      lines: ['Intercessor Squad'],
      standing: [[`vs:${squad}.line`], [`vs:${squad}.line`]],
    })
  })

  it('reads a `vs:` entry, and an allied one with its own book in a list of another', () => {
    const own = loadout(1)
    const ally = loadout(2, knights.catalogueId)
    expect([own, ally].map((sheets) => [sheets.selected?.name, weapons(sheets.selected), Boolean(sheets.vsCarriers)])).toEqual([
      ['Test Veteran', [['Test Gun', 1]], true],
      ['Test Armiger', [['Test Cannon', 1]], true],
    ])
  })
})
