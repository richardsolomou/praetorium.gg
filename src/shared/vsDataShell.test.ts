import { describe, expect, it } from 'vitest'
import rawUnits from '../../catalogue/legacy-ids/units.json' with { type: 'json' }
import { type LegacySet, type LegacySlot, legacyIdsSchema } from '../core/legacyIds'
import type { Selection } from '../core/evaluate'
import { buildUnit } from '../core/roster'
import { shelfOf } from '../server/catalogue.fixtures'
import type { LoadedCatalogue } from './catalogueIndex'
import { completeSteps } from './steps'
import { buildPick, type VsTree } from './vsDataBuild'
import { vsRosterData } from './vsDataLegality'
import { type VsRosterWithShell, vsShellDecisions, vsShellIn, vsShellOf, vsShellSpreads, vsSwornDatasheets } from './vsDataShell'

const gains = { options: { 'host.squad.weapon': { 'host.chainfist': 1 } } }
const { shell } = vsShellOf({
  squad: { unit: 'host.squad', unmatched: [], choices: { 'unit/heavy/fist|chainfist': gains, 'unit|fist-model': gains } },
})

describe('vsShellOf', () => {
  it('arms a choice on the model’s group before a weapon nested deeper', () => {
    expect(shell.squad?.['host.squad.weapon']?.['host.chainfist']?.[0]).toEqual(['unit', 'fist-model'])
  })

  it('files a catalogue option under every VS Data option that takes its choice', () => {
    const takers = { 'host.chainfist': ['host.squad.weapon', 'host.squad.sergeant-weapon'] }
    const { shell: shared } = vsShellOf({ squad: { unit: 'host.squad', unmatched: [], choices: { 'unit|fist-model': gains } } }, takers)
    expect(shared.squad?.['host.squad.sergeant-weapon']?.['host.chainfist']?.[0]).toEqual(['unit', 'fist-model'])
  })

  it('leaves a taker unfiled where the entry leaves its own option of that name unmatched', () => {
    const takers = { 'host.chainfist': ['host.squad.weapon', 'host.squad.sergeant-weapon'] }
    const units = { squad: { unit: 'host.squad', unmatched: ['sergeant|own-fist'], choices: { 'unit|fist-model': gains } } }
    const { shell: shared } = vsShellOf(units, takers, () => 'Chainfist')
    expect(shared.squad?.['host.squad.sergeant-weapon']).toBeUndefined()
  })
})

describe('vsShellOf for a choice the entry’s base already takes', () => {
  // VS Data's first fielding already holds the cannon, so the catalogue's cannon gains nothing; the lance gives it up.
  type Mapped = { options: Record<string, Record<string, number>> }
  const lance = { options: { 'host.seer.wargear': { 'host.lance': 1, 'host.cannon': -1 } } }
  const seer = (others: Record<string, Mapped>, unmatched: string[] = []) =>
    vsShellOf({
      seer: {
        unit: 'host.seer',
        base: { options: { 'host.seer.wargear': { 'host.cannon': 1 } } },
        unmatched,
        choices: { 'unit/gun|cannon': { options: {} }, ...others },
      },
    }).shell.seer

  it('files the base’s choice under the option its group gives up for every other', () => {
    expect(seer({ 'unit/gun|lance': lance })?.['host.seer.wargear']?.['host.cannon']).toEqual([['unit/gun', 'cannon']])
  })

  it('files nothing for an empty choice whose group gives up none of the base', () => {
    const pod = { options: { 'host.seer.wargear': { 'host.pod': 1 } } }
    expect(seer({ 'unit/gun|pod': pod })?.['host.seer.wargear']?.['host.cannon']).toBeUndefined()
  })

  it('files nothing where one of several other options keeps the base’s choice', () => {
    const pod = { options: { 'host.seer.wargear': { 'host.pod': 1 } } }
    expect(seer({ 'unit/gun|lance': lance, 'unit/gun|pod': pod })?.['host.seer.wargear']?.['host.cannon']).toBeUndefined()
  })

  it('files it though the group offers a weapon VS Data doesn’t hold', () => {
    expect(seer({ 'unit/gun|lance': lance }, ['unit/gun|axe'])?.['host.seer.wargear']?.['host.cannon']).toEqual([['unit/gun', 'cannon']])
  })

  it('gives back VS Data’s default where a pick takes none of the option’s choices', () => {
    // The catalogue's laser undoes the base's cannon, as a Falcon's Scatter Laser does its shuriken cannon.
    const laser = { options: { 'host.seer.wargear': { 'host.cannon': -1 } } }
    const pod = { options: { 'host.seer.extras': { 'host.pod': 1 } } }
    const filed = seer({ 'unit/gun|lance': lance, 'unit/gun|laser': laser, 'unit/extras|pod': pod })
    expect(vsShellSpreads(filed, {})).toEqual({ 'unit/gun': { laser: 1 } })
    expect(vsShellSpreads(filed, { 'host.seer.extras': { 'host.pod': 1 } })).toEqual({
      'unit/extras': { pod: 1 },
      'unit/gun': { laser: 1 },
    })
    expect(vsShellSpreads(filed, { 'host.seer.wargear': { 'host.lance': 1 } })).toEqual({ 'unit/gun': { lance: 1 } })
  })

  it('arms a saved pick’s catalogue tree with the base’s weapon beside one the map already filed', () => {
    // The seer's cannon is its gun's first option; a pick taking it with the pod builds both into the tree pricing reads.
    const upgrade = (id: string) => ({ id, name: id, type: 'upgrade' as const, collective: true })
    const between = (id: string, min: number, max: number) => [
      { id: `${id}-min`, type: 'min' as const, value: min, field: 'selections', scope: 'parent' },
      { id: `${id}-max`, type: 'max' as const, value: max, field: 'selections', scope: 'parent' },
    ]
    const { index } = shelfOf({
      selectionEntries: [
        {
          id: 'seer',
          name: 'Seer',
          type: 'unit',
          selectionEntries: [
            {
              id: 'unit',
              name: 'Seer',
              type: 'model',
              selectionEntryGroups: [
                {
                  id: 'gun',
                  name: 'Gun',
                  defaultSelectionEntryId: 'cannon',
                  constraints: between('gun', 1, 1),
                  selectionEntries: [upgrade('cannon'), upgrade('lance')],
                },
                { id: 'extras', name: 'Extras', constraints: between('extras', 0, 1), selectionEntries: [upgrade('pod')] },
              ],
            },
          ],
        },
      ] as Parameters<typeof shelfOf>[0]['selectionEntries'],
    })
    const pod = { options: { 'host.seer.extras': { 'host.pod': 1 } } }
    const spreads = vsShellSpreads(seer({ 'unit/gun|lance': lance, 'unit/extras|pod': pod }), {
      'host.seer.wargear': { 'host.cannon': 1 },
      'host.seer.extras': { 'host.pod': 1 },
    })
    const taken = (tree: Selection | undefined): string[] =>
      !tree || (tree.count ?? 1) <= 0 ? [] : [tree.id, ...(tree.selections ?? []).flatMap(taken)]
    expect(taken(buildUnit('seer', index, undefined, {}, { spreads: spreads ?? {} })?.selection)).toEqual(
      expect.arrayContaining(['cannon', 'pod']),
    )
  })
})

describe('vsShellSpreads', () => {
  it('leaves a pick that takes nothing to its own catalogue choices', () => {
    expect(vsShellSpreads(shell.squad, {})).toBeNull()
  })

  it('takes the option a nested choice hangs from, which the tree needs before the nested group applies', () => {
    const swap = 'host.captain.wargear'
    const captain = vsShellOf({
      captain: {
        unit: 'host.captain',
        unmatched: [],
        choices: {
          'unit/wargear|gauntlet': { options: { [swap]: { 'host.chainsword': 1 } } },
          'unit/wargear/gauntlet/relic|blade': { options: { [swap]: { 'host.blade': 1, 'host.chainsword': -1 } } },
        },
      },
    }).shell.captain
    expect(vsShellSpreads(captain, { [swap]: { 'host.blade': 1 } })).toEqual({
      'unit/wargear/gauntlet/relic': { blade: 1 },
      'unit/wargear': { gauntlet: 1 },
    })
  })

  it('fields the option a nested choice hangs from once where the pick also takes that option itself', () => {
    const [arm, relic] = ['host.captain.arm', 'host.captain.relic']
    const captain = vsShellOf({
      captain: {
        unit: 'host.captain',
        unmatched: [],
        choices: {
          'unit/wargear|gauntlet': { options: { [arm]: { 'host.gauntlet': 1 } } },
          'unit/wargear/gauntlet/relic|blade': { options: { [relic]: { 'host.blade': 1 } } },
        },
      },
    }).shell.captain
    expect(vsShellSpreads(captain, { [arm]: { 'host.gauntlet': 1 }, [relic]: { 'host.blade': 1 } })).toEqual({
      'unit/wargear': { gauntlet: 1 },
      'unit/wargear/gauntlet/relic': { blade: 1 },
    })
  })

  it('leaves a slotted group as its slots hold it when a choice nested under one of its options is taken', () => {
    const [arm, feed] = ['host.titan.arm', 'host.titan.feed']
    const titan = vsShellOf({
      titan: {
        unit: 'host.titan',
        unmatched: [],
        choices: { 'arms/turbo/feed|belt': { options: { [feed]: { 'host.belt': 1 } } } },
        slots: { arms: [{ option: arm, own: 'vulcan', takes: { turbo: 'host.turbo' } }] },
      },
    })
    expect(vsShellSpreads(titan.shell.titan, { [feed]: { 'host.belt': 1 } }, titan.groups?.titan)).toEqual({
      arms: { vulcan: 1, turbo: 0 },
      'arms/turbo/feed': { belt: 1 },
    })
  })

  it('fields a bearer for each weapon where one swaps on another model the weapon the option it hangs from brings', () => {
    // A Dominion Squad's special-weapon Dominion brings a storm bolter its required weapon group holds by default; the
    // meltagun swaps it, so a storm bolter and a meltagun are two Dominions, counted by the weapons they must carry.
    const loadout = 'host.dominions.loadout'
    const dominions = vsShellOf({
      dominions: {
        unit: 'host.dominions',
        unmatched: [],
        choices: {
          'unit/models|special': { options: { [loadout]: { 'host.storm-bolter': 1 } } },
          'unit/models/special/weapon|bolter': { options: {} },
          'unit/models/special/weapon|melta': { options: { [loadout]: { 'host.storm-bolter': -1, 'host.meltagun': 1 } } },
        },
      },
    }).shell.dominions
    expect(vsShellSpreads(dominions, { [loadout]: { 'host.storm-bolter': 1, 'host.meltagun': 1 } })).toEqual({
      'unit/models': { special: 2 },
      'unit/models/special/weapon': { bolter: 1, melta: 1 },
    })
  })

  it('takes an option as many times as the two options a group nested under it holds, where deeper choices take each', () => {
    const [pick, sight] = ['host.squad.pick', 'host.squad.sight']
    const squad = vsShellOf({
      squad: {
        unit: 'host.squad',
        unmatched: [],
        choices: {
          'unit/models|gunner': { options: { [pick]: { 'host.gunner': 1 } } },
          'unit/models/gunner/gun|plasma': { options: { [pick]: { 'host.plasma': 1 } } },
          'unit/models/gunner/gun|melta': { options: { [pick]: { 'host.melta': 1 } } },
          'unit/models/gunner/gun/plasma/sight|scope': { options: { [sight]: { 'host.scope': 1 } } },
          'unit/models/gunner/gun/melta/sight|auspex': { options: { [sight]: { 'host.auspex': 1 } } },
        },
      },
    }).shell.squad
    expect(vsShellSpreads(squad, { [sight]: { 'host.scope': 1, 'host.auspex': 1 } })).toEqual({
      'unit/models/gunner/gun/plasma/sight': { scope: 1 },
      'unit/models/gunner/gun/melta/sight': { auspex: 1 },
      'unit/models/gunner/gun': { plasma: 1, melta: 1 },
      'unit/models': { gunner: 2 },
    })
  })
})

describe('a slotted group', () => {
  // A Warhound Titan's arms: one catalogue group holding two weapons, where VS Data gives each arm its own option.
  const plasmaArm = 'warhound.plasma-blastgun-arm'
  const vulcanArm = 'warhound.vulcan-mega-bolter-arm'
  const slots: Record<string, LegacySlot[]> = {
    arms: [
      { option: plasmaArm, own: 'plasma', takes: { vulcan: 'vulcan', inferno: 'inferno', turbo: 'turbo' } },
      { option: vulcanArm, own: 'vulcan', takes: { plasma: 'plasma', inferno: 'inferno', turbo: 'turbo' } },
    ],
  }
  const base = { options: { [plasmaArm]: { vulcan: 1 } } }
  const titan = vsShellOf({ warhound: { unit: 'titan-legions.warhound-titan', base, choices: {}, unmatched: [], slots } })
  const spreadsOf = (options: Record<string, Record<string, number>>) =>
    vsShellSpreads(titan.shell.warhound, options, titan.groups?.warhound)

  it('files each weapon under every arm that takes it', () => {
    expect(titan.shell.warhound?.[plasmaArm]?.turbo).toEqual([['arms', 'turbo']])
    expect(titan.shell.warhound?.[vulcanArm]?.turbo).toEqual([['arms', 'turbo']])
  })

  it('arms each arm a pick leaves alone with its own weapon', () => {
    expect(spreadsOf({})).toEqual({ arms: { plasma: 1, vulcan: 1, inferno: 0, turbo: 0 } })
    expect(spreadsOf({ [vulcanArm]: { inferno: 1 } })).toEqual({ arms: { plasma: 1, vulcan: 0, inferno: 1, turbo: 0 } })
  })

  it('arms two of one weapon where both arms take it', () => {
    expect(spreadsOf({ [plasmaArm]: { turbo: 1 }, [vulcanArm]: { turbo: 1 } })).toEqual({
      arms: { plasma: 0, vulcan: 0, inferno: 0, turbo: 2 },
    })
  })
})

describe('a set group', () => {
  // A Hekaton Land Fortress's sponsons, as `options.json` reads them whole: each held set beside the VS Data selections it is.
  const oneSponson = 'hekaton.twin-bolt-cannon'
  const bothSponsons = 'hekaton.2-twin-bolt-cannon'
  const sets: Record<string, LegacySet[]> = {
    sponsons: [
      { held: { bolt: 2 }, options: {} },
      { held: { beamer: 1, bolt: 1 }, options: { [oneSponson]: { beamer: 1 } } },
      { held: { beamer: 2 }, options: { [bothSponsons]: { 'two-beamers': 1 } } },
    ],
  }
  const hekaton = vsShellOf({ hekaton: { unit: 'leagues-of-votann.hekaton-land-fortress', choices: {}, unmatched: [], sets } })
  const spreadsOf = (options: Record<string, Record<string, number>>) =>
    vsShellSpreads(hekaton.shell.hekaton, options, hekaton.groups?.hekaton)

  it('spreads the held set of the row a pick takes', () => {
    expect(spreadsOf({})).toEqual({ sponsons: { beamer: 0, bolt: 2 } })
    expect(spreadsOf({ [bothSponsons]: { 'two-beamers': 1 } })).toEqual({ sponsons: { beamer: 2, bolt: 0 } })
  })

  it('spreads nothing where no row holds what a pick takes, though each choice alone is in one', () => {
    expect(spreadsOf({ [oneSponson]: { beamer: 1 } })).toEqual({ sponsons: { beamer: 1, bolt: 1 } })
    expect(spreadsOf({ [oneSponson]: { beamer: 1 }, [bothSponsons]: { 'two-beamers': 1 } })).toBeNull()
  })

  // Hernkyn Pioneers: one VS Data option holds the ion beamer a heavy weapon set reads and the rollbar searchlight another
  // group maps key by key.
  const pioneerWargear = 'pioneers.wargear'
  const pioneerSets: Record<string, LegacySet[]> = {
    heavy: [
      { held: {}, options: {} },
      { held: { beamer: 1 }, options: { [pioneerWargear]: { 'ion-beamer': 1 } } },
    ],
  }
  const pioneers = vsShellOf({
    pioneers: {
      unit: 'leagues-of-votann.hernkyn-pioneers',
      choices: { 'rollbar|searchlight': { options: { [pioneerWargear]: { searchlight: 1 } } } },
      unmatched: [],
      sets: pioneerSets,
    },
  })
  const pioneerSpreads = (options: Record<string, Record<string, number>>) =>
    vsShellSpreads(pioneers.shell.pioneers, options, pioneers.groups?.pioneers)

  it('spreads a mapped choice key by key beside a set group that shares its VS Data option', () => {
    expect(pioneerSpreads({ [pioneerWargear]: { searchlight: 1 } })).toEqual({ heavy: { beamer: 0 }, rollbar: { searchlight: 1 } })
    expect(pioneerSpreads({ [pioneerWargear]: { 'ion-beamer': 1, searchlight: 1 } })).toEqual({
      heavy: { beamer: 1 },
      rollbar: { searchlight: 1 },
    })
  })

  // Dire Avengers: a set group holds the shrine tokens, while the Exarch's catapult gives back the diresword the base takes.
  const exarch = 'avengers.exarch-weapon'
  const avengers = vsShellOf({
    avengers: {
      unit: 'aeldari.dire-avengers',
      base: { options: { [exarch]: { diresword: 1 } } },
      choices: {
        'exarch/weapon|glaive': { options: { [exarch]: { diresword: -1, glaive: 1 } } },
        'exarch/weapon|catapult': { options: { [exarch]: { diresword: -1 } } },
      },
      unmatched: [],
      sets: {
        shrine: [
          { held: {}, options: {} },
          { held: { token: 1 }, options: { 'avengers.wargear': { token: 1 } } },
        ],
      },
    },
  })
  const avengerSpreads = (options: Record<string, Record<string, number>>) =>
    vsShellSpreads(avengers.shell.avengers, options, avengers.groups?.avengers)

  it('gives back the base’s default beside a set group’s row, never into it', () => {
    expect(avengerSpreads({})).toEqual({ shrine: { token: 0 }, 'exarch/weapon': { catapult: 1 } })
    expect(avengerSpreads({ 'avengers.wargear': { token: 1 } })).toEqual({ shrine: { token: 1 }, 'exarch/weapon': { catapult: 1 } })
    expect(avengerSpreads({ 'avengers.wargear': { token: 1 }, [exarch]: { glaive: 1 } })).toEqual({
      shrine: { token: 1 },
      'exarch/weapon': { glaive: 1 },
    })
  })

  // Ynnari Reavers: the row holding a caltrops and a grav-talon together comes first, yet each choice stands for the
  // option that gives it alone, so the grav-talon is never read as a caltrops pick.
  const reaverWargear = 'reavers.wargear'
  const reavers = vsShellOf({
    reavers: {
      unit: 'aeldari.ynnari-reavers',
      choices: {},
      unmatched: [],
      sets: {
        bikes: [
          { held: { caltrops: 1, talon: 1 }, options: { [reaverWargear]: { 'cluster-caltrops': 1, 'grav-talon': 1 } } },
          { held: { caltrops: 1 }, options: { [reaverWargear]: { 'cluster-caltrops': 1 } } },
          { held: { talon: 1 }, options: { [reaverWargear]: { 'grav-talon': 1 } } },
          { held: {}, options: {} },
        ],
      },
    },
  })

  it('files each choice under the option whose row gives it alone', () => {
    expect(reavers.shell.reavers?.[reaverWargear]?.['grav-talon']?.[0]).toEqual(['bikes', 'talon'])
    expect(reavers.shell.reavers?.[reaverWargear]?.['cluster-caltrops']?.[0]).toEqual(['bikes', 'caltrops'])
  })

  it('files a choice only rows mixing options give under the first such row, whatever its size', () => {
    const mixed = vsShellOf({
      mixed: {
        unit: 'mixed',
        choices: {},
        unmatched: [],
        sets: {
          bikes: [
            { held: { a: 1, b: 1, c: 1 }, options: { [reaverWargear]: { shared: 1 } } },
            { held: { d: 1, e: 1 }, options: { [reaverWargear]: { shared: 1 } } },
          ],
        },
      },
    })
    expect(mixed.shell.mixed?.[reaverWargear]?.shared?.[0]).toEqual(['bikes', 'a'])
  })
})

describe('vsSwornDatasheets', () => {
  const units = { prince: 'host.prince', nurgle: 'host.grinder', khorne: 'host.grinder' }
  const allegiances = { prince: 'host.khorne', nurgle: 'host.nurgle', khorne: 'host.khorne' }

  it('keeps an entry alone from standing for the god a pick without one reads as', () => {
    expect(vsSwornDatasheets(units, allegiances)).not.toHaveProperty('prince')
  })

  it('starts neither Daemon Prince of Chaos sworn to the god its catalogue entry reads as', () => {
    const { ids, allegiances: frozen = {} } = legacyIdsSchema.parse(rawUnits)
    expect(Object.keys(vsSwornDatasheets(ids, frozen)).filter((entryId) => ids[entryId]?.includes('daemon-prince'))).toEqual([])
  })

  it('reads each of a unit’s datasheets split by god as standing for its own', () => {
    expect(vsSwornDatasheets(units, allegiances)).toEqual({ nurgle: 'host.nurgle', khorne: 'host.khorne' })
  })
})

describe('a shell for an entry the options map leaves partly unmatched', () => {
  const between = (id: string, min: number, max: number) => [
    { id: `${id}-min`, type: 'min' as const, value: min, field: 'selections', scope: 'parent' },
    { id: `${id}-max`, type: 'max' as const, value: max, field: 'selections', scope: 'parent' },
  ]
  const weapons = (id: string, names: string[]) => ({
    id,
    name: 'Weapons',
    defaultSelectionEntryId: names[0],
    constraints: between(id, 1, 1),
    selectionEntries: names.map((name) => ({ id: name, name, type: 'upgrade' as const, collective: true })),
  })
  const ability = (id: string, name: string) => ({
    id: `${id}-ability`,
    name,
    typeName: 'Abilities',
    characteristics: [{ name: 'Description', $text: name }],
  })
  const model = (id: string, min: number, max: number, groups: object[] = [weapons(`${id}-weapons`, [`${id}-spear`, `${id}-axe`])]) => ({
    id,
    name: id,
    type: 'model' as const,
    constraints: between(id, min, max),
    selectionEntryGroups: groups,
  })
  // A Dreadnought whose Magna-grapple, when `hides`, a modifier hides once its Smoke launchers are taken.
  const dreadnought = (hides: boolean) => ({
    id: 'dread',
    name: 'Dreadnought',
    type: 'unit',
    selectionEntries: [
      {
        ...model('dread-model', 1, 1, [
          weapons('dread-weapons', ['fist', 'claw']),
          {
            id: 'dread-wargear',
            name: 'Wargear',
            constraints: between('dread-wargear', 0, 1),
            selectionEntries: [{ id: 'smoke', name: 'Smoke launchers', type: 'upgrade' }],
          },
        ]),
        profiles: [
          {
            ...ability('grapple', 'Magna-grapple'),
            ...(hides
              ? {
                  modifiers: [
                    {
                      type: 'set',
                      field: 'hidden',
                      value: true,
                      conditions: [
                        { type: 'atLeast', value: 1, field: 'selections', scope: 'parent', childId: 'smoke', includeChildSelections: true },
                      ],
                    },
                  ],
                }
              : {}),
          },
        ],
      },
    ],
  })
  const shelf = (hides: boolean) =>
    shelfOf({
      selectionEntries: [
        { id: 'wardens', name: 'Wardens', type: 'unit', selectionEntries: [model('warden', 3, 3)] },
        {
          id: 'reavers',
          name: 'Reavers',
          type: 'unit',
          selectionEntries: [model('reaver', 3, 3), model('blaster', 0, 1, [weapons('blaster-wargear', ['talon', 'grav-talon'])])],
        },
        {
          id: 'jetbike-riders',
          name: 'Jetbike riders',
          type: 'unit',
          selectionEntries: [
            model('rider', 3, 3, [
              {
                ...weapons('rider-wargear', ['heat-lance']),
                selectionEntries: [
                  { id: 'heat-lance', name: 'Heat lance', type: 'upgrade', collective: true },
                  {
                    id: 'grav-talon',
                    name: 'Grav-talon',
                    type: 'upgrade',
                    collective: true,
                    profiles: [ability('grav-talon', 'Grav Talon')],
                  },
                ],
              },
            ]),
          ],
        },
        {
          id: 'overseer',
          name: 'Overseer',
          type: 'unit',
          selectionEntries: [
            model('overseer', 1, 1, [
              weapons('overseer-weapons', ['claws', 'staff']),
              {
                id: 'overseer-upgrades',
                name: 'Upgrades',
                constraints: between('overseer-upgrades', 0, 1),
                selectionEntries: [
                  { id: 'united', name: 'United in Destruction', type: 'upgrade', profiles: [ability('united', 'United in Destruction')] },
                ],
              },
            ]),
          ],
        },
        {
          id: 'breachers',
          name: 'Breachers',
          type: 'unit',
          selectionEntryGroups: [
            {
              id: 'armsmen',
              name: 'Armsmen',
              constraints: between('armsmen', 10, 10),
              selectionEntries: [model('armsman', 9, 10, []), model('armsman-power', 0, 1, [])],
            },
          ],
        },
        dreadnought(hides),
      ] as Parameters<typeof shelfOf>[0]['selectionEntries'],
    })
  const loaded = shelf(true)
  const partly = (entryId: string, key: string) =>
    vsShellOf({ [entryId]: { unit: 'host.unit', unmatched: ['elsewhere|other'], choices: { [key]: gains } } }) as VsRosterWithShell
  const decided = (on: LoadedCatalogue, vsRoster: VsRosterWithShell, entryId: string) => {
    const at = { ...on, vsRoster }
    completeSteps(vsShellDecisions(at))
    return vsShellIn(at, 'cat', entryId)
  }
  const shellOf = (entryId: string, key: string) => decided(loaded, partly(entryId, key), entryId)
  const smoke = 'dread-model/dread-wargear|smoke'

  it('keeps one whose matched choice arms a model the unit fields', () =>
    expect(shellOf('wardens', 'warden/warden-weapons|warden-axe')).toBeDefined())

  it('gives none where a matched choice would field a model the unit has none of', () =>
    expect(shellOf('reavers', 'blaster/blaster-wargear|grav-talon')).toBeUndefined())

  it('gives none where a matched choice picks a model', () => expect(shellOf('breachers', 'armsmen|armsman-power')).toBeUndefined())

  it("reads a book's own shell of an entry another book shares, decided on that book's datasheet", () => {
    // The second book fields the first's wardens as another faction's unit, as each Chaos book fields the Titans of Titan Legions.
    const books = shelfOf(
      {
        selectionEntries: [{ id: 'wardens', name: 'Wardens', type: 'unit', selectionEntries: [model('warden', 3, 3)] }] as Parameters<
          typeof shelfOf
        >[0]['selectionEntries'],
      },
      { catalogueLinks: [{ targetId: 'cat', importRootEntries: true }] },
    )
    const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
    const wardensOf = (faction: string) => ({
      unit: { [`${faction}.wardens`]: record('Wardens', { faction, keywords: [], sizes: [3] }) },
      model: {
        [`${faction}.wardens.warden`]: record('Warden', {
          unit: `${faction}.wardens`,
          min: 3,
          max: 3,
          wargear: { [`${faction}.spear`]: 1 },
        }),
      },
      wargear: { [`${faction}.spear`]: record('Spear', {}), [`${faction}.axe`]: record('Axe', {}) },
      'roster-option': {
        [`${faction}.wardens.weapons`]: record('Option', {
          unit: `${faction}.wardens`,
          carrier: `${faction}.wardens.warden`,
          choose: { min: 0, max: 1 },
          per: 'carrier',
          choices: [`${faction}.axe`],
          replaces: { [`${faction}.spear`]: 1 },
        }),
      },
    })
    const [host, other] = [wardensOf('host'), wardensOf('other')]
    const release = vsRosterData(
      {
        release: 'test',
        rulesVersion: { edition: '11th', update: 'test' },
        unavailable: [],
        points: [],
        definitions: {
          faction: { host: record('Host', {}), other: record('Other', {}) },
          unit: { ...host.unit, ...other.unit },
          model: { ...host.model, ...other.model },
          wargear: { ...host.wargear, ...other.wargear },
          'roster-option': { ...host['roster-option'], ...other['roster-option'] },
        },
      },
      {
        books: { cat: 'host', 'cat-1': 'other' },
        detachments: {},
        units: { wardens: 'host.wardens', 'cat-1/wardens': 'other.wardens' },
        enhancements: {},
      },
      null,
      () => 'Wardens',
    )
    const axe = 'warden/warden-weapons|warden-axe'
    const filed = vsShellOf({
      'cat-1/wardens': {
        unit: 'other.wardens',
        unmatched: ['elsewhere|other'],
        choices: { [axe]: { options: { 'other.wardens.weapons': { 'other.axe': 1 } } } },
      },
      wardens: { unit: 'host.wardens', unmatched: [], choices: { [axe]: { options: { 'host.wardens.weapons': { 'host.axe': 1 } } } } },
    })
    // A third book that VS Data fields no unit for keeps no shell, rather than the first book's.
    const at = { ...books, vsRoster: { ...release, ...filed, units: { ...release.units, 'cat-2/wardens': null } } }
    completeSteps(vsShellDecisions(at))
    expect(['cat', 'cat-1', 'cat-2'].map((book) => Object.keys(vsShellIn(at, book, 'wardens') ?? {}))).toEqual([
      ['host.wardens.weapons'],
      ['other.wardens.weapons'],
      [],
    ])
  })

  it("gives none where a matched choice's wargear brings an ability the tree's own selection lacks", () =>
    expect(shellOf('jetbike-riders', 'rider/rider-wargear|grav-talon')).toBeUndefined())

  it("gives none where a matched upgrade brings an ability the tree's own selection lacks", () =>
    expect(shellOf('overseer', 'overseer/overseer-upgrades|united')).toBeUndefined())

  describe('a VS pick of the overseer', () => {
    const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
    const option = (choices: string[], replaces = {}) =>
      record('Option', { unit: 'host.unit', carrier: 'host.unit.overseer', choose: { min: 0, max: 1 }, per: 'carrier', choices, replaces })
    const release = vsRosterData(
      {
        release: 'test',
        rulesVersion: { edition: '11th', update: 'test' },
        unavailable: [],
        points: [],
        definitions: {
          faction: { host: record('Host', {}) },
          unit: { 'host.unit': record('Overseer', { faction: 'host', keywords: [], sizes: [1] }) },
          model: { 'host.unit.overseer': record('Overseer', { unit: 'host.unit', min: 1, max: 1, wargear: { 'host.claws': 1 } }) },
          wargear: { 'host.claws': record('Claws', {}), 'host.staff': record('Staff', {}), 'host.united': record('United', {}) },
          'roster-option': {
            'host.unit.weapons': option(['host.staff'], { 'host.claws': 1 }),
            'host.unit.upgrades': option(['host.united']),
          },
        },
      },
      { books: { cat: 'host' }, detachments: {}, units: { overseer: 'host.unit' }, enhancements: {} },
      null,
      () => 'Overseer',
    )
    const united = { 'overseer/overseer-upgrades|united': { options: { 'host.unit.upgrades': { 'host.united': 1 } } } }
    const vs = { models: { 'host.unit.overseer': 1 }, options: { 'host.unit.weapons': { 'host.staff': 1 } } }
    const takenBy = (
      entry: { unmatched: string[]; choices: Record<string, { options: Record<string, Record<string, number>> }> },
      tree: VsTree,
    ) => {
      const mapped = vsShellOf({ overseer: { unit: 'host.unit', ...entry } })
      const built = buildPick(
        { ...loaded, vsRoster: { ...release, ...mapped } },
        { entryId: 'overseer', vs },
        { catalogueId: 'cat', detachmentIds: [] },
        {},
        tree,
      )
      const taken = (selection?: Selection): string[] =>
        selection && (selection.count ?? 1) > 0 ? [selection.id, ...(selection.selections ?? []).flatMap(taken)] : []
      return taken(built?.selection)
    }

    it('shows none of the default its unmapped weapon gives up where no choice of that slot is left to empty it', () =>
      expect(takenBy({ unmatched: ['overseer/overseer-weapons|staff'], choices: united }, 'loadout')).not.toContain('claws'))
  })

  it('gives none where a matched choice hides an ability by a modifier', () => expect(shellOf('dread', smoke)).toBeUndefined())

  it('decides each loaded catalogue on its own', () => {
    const raw = partly('dread', smoke)
    expect([decided(shelf(true), { ...raw }, 'dread'), decided(shelf(false), { ...raw }, 'dread')].map(Boolean)).toEqual([false, true])
  })

  it('gives a read before the warm-up the decision the warm-up reaches', () => {
    const cases: [string, string][] = [
      ['wardens', 'warden/warden-weapons|warden-axe'],
      ['jetbike-riders', 'rider/rider-wargear|grav-talon'],
    ]
    const firstRead = ([entryId, key]: [string, string]) =>
      Boolean(vsShellIn({ ...loaded, vsRoster: partly(entryId, key) }, 'cat', entryId))
    const warmedUp = ([entryId, key]: [string, string]) => Boolean(decided(loaded, partly(entryId, key), entryId))
    expect(cases.map(firstRead)).toEqual(cases.map(warmedUp))
  })
})
