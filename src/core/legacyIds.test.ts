import { expect, it } from 'vitest'
import { legacyOptionSelections, type LegacyOptions } from './legacyIds'

// A Captain's wargear group: the Relic Shield loadout, or the master-crafted power weapon loadout with a melee swap beneath it.
const captain: LegacyOptions[string] = {
  unit: 'space-marines.captain',
  choices: {
    'ccdb-b984-df14-9b54|1fd4-9cd4-eda6-baad': { options: { 'captain-master-crafted-bolter': { 'relic-shield': 1 } } },
    'ccdb-b984-df14-9b54|c6aa-b3a5-4ff3-e0d3': { options: {} },
    'ccdb-b984-df14-9b54/c6aa-b3a5-4ff3-e0d3/1591-a4ae-50fb-3c21|667f-2fe-d8c8-c6f7': {
      options: { 'captain-master-crafted-power-weapon': { 'power-fist': 1 } },
    },
  },
  unmatched: [],
}

it('skips a key beneath an option the pick no longer takes', () => {
  const pick = {
    choices: {
      'ccdb-b984-df14-9b54': '1fd4-9cd4-eda6-baad',
      'ccdb-b984-df14-9b54/c6aa-b3a5-4ff3-e0d3/1591-a4ae-50fb-3c21': '667f-2fe-d8c8-c6f7',
    },
  }
  const built = [{ key: 'ccdb-b984-df14-9b54', room: 1, chosen: '1fd4-9cd4-eda6-baad' }]
  expect(legacyOptionSelections(captain, pick, () => 0, built)?.selections).toEqual({
    'captain-master-crafted-bolter': { 'relic-shield': 1 },
  })
})

it('reads a key in a group inside a choice the pick holds', () => {
  const kit: LegacyOptions[string] = {
    unit: 'synthetic.unit',
    choices: { 'kit|sword': { options: { kit: { sword: 1 } } }, 'kit/extras|bomb': { options: { extras: { bomb: 1 } } } },
    unmatched: [],
  }
  const built = [{ key: 'kit', room: 1, chosen: 'sword' }]
  expect(legacyOptionSelections(kit, { choices: { kit: 'sword', 'kit/extras': 'bomb' } }, () => 0, built)?.selections).toEqual({
    kit: { sword: 1 },
    extras: { bomb: 1 },
  })
})

it('reads a key beneath the composition the unit is built at, where the saved choice names another', () => {
  // A 10-model Death Korps squad saved with its Unit Composition naming the 20-model option.
  const korps: LegacyOptions[string] = {
    unit: 'astra-militarum.death-korps-of-krieg',
    choices: {
      'eeb5-da75-458b-3b0|c410-f974-c7c4-8732': { options: {} },
      'eeb5-da75-458b-3b0|fb5f-f0c4-e28-2496': { options: {} },
      'eeb5-da75-458b-3b0/c410-f974-c7c4-8732/4c39-2d84-6e06-46d4|879c-a5ba-d23b-8c53': {
        options: { 'death-korps-trooper-wargear': { 'vox-caster': 1 } },
      },
    },
    unmatched: [],
  }
  const pick = {
    choices: { 'eeb5-da75-458b-3b0': 'fb5f-f0c4-e28-2496' },
    spreads: { 'eeb5-da75-458b-3b0/c410-f974-c7c4-8732/4c39-2d84-6e06-46d4': { '879c-a5ba-d23b-8c53': 1 } },
  }
  const built = [{ key: 'eeb5-da75-458b-3b0', room: 1, chosen: 'c410-f974-c7c4-8732' }]
  expect(legacyOptionSelections(korps, pick, () => 0, built)?.selections).toEqual({
    'death-korps-trooper-wargear': { 'vox-caster': 1 },
  })
})

it('reads a key beneath another option of a choice holding several, saved as one', () => {
  // A Battle Sisters group of room 3 saved as one option, with a spread beneath another of its options.
  const sisters: LegacyOptions[string] = {
    unit: 'adepta-sororitas.battle-sisters-squad',
    choices: {
      '6dd7-c429-9056-8e88|cc4b-338b-47bd-edde': { options: { 'battle-sister-wargear': { 'simulacrum-imperialis': 1 } } },
      '6dd7-c429-9056-8e88|b9ca-9321-2490-8232': { options: {} },
      '6dd7-c429-9056-8e88/b9ca-9321-2490-8232/3dcf-893a-6989-4d7|ed5f-bf03-c63f-c957': {
        options: { 'battle-sister-loadout': { 'artificer-crafted-storm-bolter': 1, meltagun: -1 } },
      },
    },
    unmatched: [],
  }
  const pick = {
    choices: { '6dd7-c429-9056-8e88': 'cc4b-338b-47bd-edde' },
    spreads: { '6dd7-c429-9056-8e88/b9ca-9321-2490-8232/3dcf-893a-6989-4d7': { 'ed5f-bf03-c63f-c957': 1 } },
  }
  const built = [{ key: '6dd7-c429-9056-8e88', room: 3, chosen: 'cc4b-338b-47bd-edde' }]
  expect(legacyOptionSelections(sisters, pick, () => 0, built)?.selections).toEqual({
    'battle-sister-wargear': { 'simulacrum-imperialis': 1 },
    'battle-sister-loadout': { 'artificer-crafted-storm-bolter': 1, meltagun: -1 },
  })
})

it('reads a one-option choice by the option the unit is built with, where the saved choice names another', () => {
  // A Corsair Voidscarred Felarch saved with the shuriken rifle, which the built unit holds as its shuriken pistol.
  const felarch = '2680-91e2-ce97-f58a/d804-276c-23b2-e1ea/aeb6-9231-5af4-29f2'
  const voidscarred: LegacyOptions[string] = {
    unit: 'aeldari.corsair-voidscarred',
    choices: {
      [`${felarch}|3878-3965-4758-16b7`]: { options: {} },
      [`${felarch}|9270-01ab-edbd-d24d`]: { options: { 'voidscarred-felarch-shuriken-pistol': { 'shuriken-rifle': 1 } } },
    },
    unmatched: [],
  }
  const built = [{ key: felarch, room: 1, chosen: '3878-3965-4758-16b7' }]
  expect(legacyOptionSelections(voidscarred, { choices: { [felarch]: '9270-01ab-edbd-d24d' } }, () => 0, built)?.selections).toEqual({})
})

it('reads a one-option choice once for each copy of the entry the unit builds it on', () => {
  // Mortifiers at 2 models: one Mortifier entry of 2 copies, so its one-option wargear choice arms both.
  const wargear = 'd974-8966-7e4c-f3f7/f027-a14f-7bcb-90fd/b7f3-d0d1-889d-17d9'
  const sarcophagus = 'e8dd-ba31-be8a-ef32'
  const mortifiers: LegacyOptions[string] = {
    unit: 'adepta-sororitas.mortifiers',
    choices: { [`${wargear}|${sarcophagus}`]: { options: { 'mortifier-wargear': { 'anchorite-sarcophagus': 1 } } } },
    unmatched: [],
  }
  const fielded = (copies: number) => ({
    id: 'c17e-9345-c79b-ce1',
    selections: [
      {
        id: 'd974-8966-7e4c-f3f7',
        selections: [
          { id: 'f027-a14f-7bcb-90fd', count: copies, selections: [{ id: 'b7f3-d0d1-889d-17d9', selections: [{ id: sarcophagus }] }] },
        ],
      },
    ],
  })
  const pick = { choices: { [wargear]: sarcophagus } }
  const built = [{ key: wargear, room: 1, chosen: sarcophagus }]
  expect(legacyOptionSelections(mortifiers, pick, () => 0, built, { selection: fielded(1) })?.selections).toEqual({
    'mortifier-wargear': { 'anchorite-sarcophagus': 1 },
  })
  expect(legacyOptionSelections(mortifiers, pick, () => 0, built, { selection: fielded(2) })?.selections).toEqual({
    'mortifier-wargear': { 'anchorite-sarcophagus': 2 },
  })
})

it('reads a group the squad divides, saved as one choice, as the counts the unit is built with', () => {
  // Mortifiers at 2 models saved with one choice of heavy bolters, which the builder gives both Mortifiers.
  const weapons = 'd974-8966-7e4c-f3f7/f027-a14f-7bcb-90fd/b7f3-d0d1-889d-17d9/1a3c-ae5-9114-2571'
  const flamers = '3d82-2de6-94e9-10e0'
  const heavyBolters = 'e051-7805-62df-3a82'
  const mortifiers: LegacyOptions[string] = {
    unit: 'adepta-sororitas.mortifiers',
    choices: {
      [`${weapons}|${flamers}`]: { options: {} },
      [`${weapons}|${heavyBolters}`]: {
        options: { 'adepta-sororitas.mortifiers.mortifier-2-heavy-bolter': { 'adepta-sororitas.mortifiers.2-mortifier-flamer': 1 } },
      },
    },
    unmatched: [],
  }
  // One Mortifier, the first fielding, holds the flamers.
  const firstHeld = (key: string, option: string) => (key === weapons && option === flamers ? 1 : 0)
  const built = [
    {
      key: weapons,
      room: 2,
      chosen: heavyBolters,
      options: [
        { id: flamers, count: 0 },
        { id: heavyBolters, count: 2 },
      ],
    },
  ]
  expect(legacyOptionSelections(mortifiers, { choices: { [weapons]: heavyBolters } }, firstHeld, built)?.selections).toEqual({
    'adepta-sororitas.mortifiers.mortifier-2-heavy-bolter': { 'adepta-sororitas.mortifiers.2-mortifier-flamer': 2 },
  })
})

// A Sternguard Veteran Squad of 5: the heavy-weapon veteran adds a heavy bolter, and his weapon choice can swap it.
const squad = 'edfc-d6af-480a-d5fc'
const veteran = '5700-4122-349a-e5da'
const heavy = 'afda-2132-147f-d0f1'
const heavyWeapon = `${squad}/${heavy}/aa4b-2171-7fc3-b3a2`
const sternguard: LegacyOptions[string] = {
  unit: 'space-marines.sternguard-veteran-squad',
  choices: {
    [`${squad}|${veteran}`]: { options: {} },
    [`${squad}|${heavy}`]: { options: { 'artificer-firearm': { 'heavy-bolter': 1 } } },
    [`${heavyWeapon}|93e2-aa65-5303-5ea9`]: { options: { 'artificer-firearm': { 'heavy-bolter': -1, pyrecannon: 1 } } },
  },
  unmatched: [],
}
const squadFirstHeld = (key: string, option: string) => (key === squad && option === veteran ? 4 : 0)
const builtSquad = [
  {
    key: squad,
    room: 4,
    chosen: heavy,
    options: [
      { id: veteran, count: 3 },
      { id: heavy, count: 1 },
    ],
  },
  { key: heavyWeapon, room: 1, chosen: '93e2-aa65-5303-5ea9' },
]

it('reads the option a saved key sits beneath as the unit is built, where the pick leaves it out of its group', () => {
  const swap = { [heavyWeapon]: '93e2-aa65-5303-5ea9' }
  const pyrecannon = { 'artificer-firearm': { 'heavy-bolter': 0, pyrecannon: 1 } }
  expect(
    legacyOptionSelections(sternguard, { choices: swap, spreads: { [squad]: { [veteran]: 3 } } }, squadFirstHeld, builtSquad)?.selections,
  ).toEqual(pyrecannon)
  expect(legacyOptionSelections(sternguard, { choices: swap }, squadFirstHeld, builtSquad)?.selections).toEqual(pyrecannon)
  // A group saved as one choice reads the option at the count the unit is built with.
  expect(legacyOptionSelections(sternguard, { choices: { ...swap, [squad]: heavy } }, squadFirstHeld, builtSquad)?.selections).toEqual(
    pyrecannon,
  )
})

it('reads a saved key alone where the option it sits beneath is unmatched', () => {
  const { [`${squad}|${heavy}`]: _unmatched, ...choices } = sternguard.choices
  const unmatchedHeavy = { ...sternguard, choices, unmatched: [`${squad}|${heavy}`] }
  expect(
    legacyOptionSelections(unmatchedHeavy, { choices: { [heavyWeapon]: '93e2-aa65-5303-5ea9' } }, squadFirstHeld, builtSquad)?.selections,
  ).toEqual({ 'artificer-firearm': { 'heavy-bolter': -1, pyrecannon: 1 } })
})

it('reads nothing for a saved key the build leaves behind, not even the option it sits beneath', () => {
  const unit = { selection: { id: 'sternguard' }, left: [heavyWeapon] }
  expect(
    legacyOptionSelections(sternguard, { choices: { [heavyWeapon]: '93e2-aa65-5303-5ea9' } }, squadFirstHeld, builtSquad, unit)?.selections,
  ).toEqual({})
})

it('reads a choice the map fields a pick with as the map holds it, not as the unit is built', () => {
  // An Einhyr Hearthguard pick fielded with the map's floor, whose gauntlet choice the floor leaves unmatched.
  const gauntlet = '35b8-185c-c7f5-78ad/6be0-87e2-a6a6-4d89'
  const crest = '35b8-185c-c7f5-78ad/2196-580e-e955-7438'
  const hearthguard: LegacyOptions[string] = {
    unit: 'leagues-of-votann.einhyr-hearthguard',
    choices: {
      [`${gauntlet}|65c7-0826-fdc5-4c70`]: { options: { 'hesyr-concussion-gauntlet': { 'graviton-hammer': 1 } } },
      [`${crest}|fee2-1d3d-f0af-903d`]: { options: { 'hesyr-weavefield-crest': { 'teleport-crest': 1 } } },
    },
    unmatched: [`${gauntlet}|`],
    floor: { [gauntlet]: '' },
  }
  const pick = { floor: true, choices: { [crest]: 'fee2-1d3d-f0af-903d' }, spreads: { [gauntlet]: { '65c7-0826-fdc5-4c70': 1 } } }
  const built = [
    { key: gauntlet, room: 1, chosen: '65c7-0826-fdc5-4c70' },
    { key: crest, room: 1, chosen: 'fee2-1d3d-f0af-903d' },
  ]
  expect(legacyOptionSelections(hearthguard, pick, () => 0, built)).toBeNull()
})

it('reads keys beneath a composition the pick never saved as saved, where the unit is built at another', () => {
  // Allarus Custodians saved beneath one Unit Composition option, built at the other, the composition itself unsaved.
  const composition = 'pc-b139cbeb2d877261459acf38'
  const left = `${composition}/pc-5f0dbfb66da23c867c1d0e4d/pc-d22198c24d3891b4be9b5a4d/pc-69e1ec0e22931506a896e0dd`
  const allarus: LegacyOptions[string] = {
    unit: 'adeptus-custodes.allarus-custodians',
    choices: {
      [`${composition}|pc-5f0dbfb66da23c867c1d0e4d`]: { options: {} },
      [`${composition}|pc-e37294357ffee1c00c5eeca0`]: { options: {} },
      [`${left}|pc-a553b07898bde0271f9f0464`]: { options: {} },
      [`${left}|pc-9b1e1489aa9959306552e493`]: { options: { wargear: { item: 1 } } },
    },
    unmatched: [],
  }
  const pick = { spreads: { [left]: { 'pc-a553b07898bde0271f9f0464': 0, 'pc-9b1e1489aa9959306552e493': 2 } } }
  const built = [{ key: composition, room: 1, chosen: 'pc-e37294357ffee1c00c5eeca0' }]
  expect(legacyOptionSelections(allarus, pick, () => 0, built)?.selections).toEqual({ wargear: { item: 2 } })
})

it('skips keys the build leaves behind beneath a composition the pick never saved', () => {
  // Twenty Cadian Shock Troops sized by their model count, saved with the 20-model special weapons and a leftover
  // 10-model flamer, which the build leaves behind because the 20-model group is saved.
  const ten = 'a248-ec80-fb12-ee06/3477-98aa-ca79-414/c948-42fa-f79c-cba6/f824-185a-a96e-3bdf'
  const twenty = 'a248-ec80-fb12-ee06/6f72-94d9-b0df-e130/8a51-d199-31e8-322e/f8a4-299a-ae8c-91d2'
  const flamer = 'decb-e366-9b9f-b0be'
  const plasma = '103a-aceb-392d-b414'
  const cadians: LegacyOptions[string] = {
    unit: 'astra-militarum.cadian-shock-troops',
    choices: {
      [`${ten}|${flamer}`]: { options: { lasgun: { flamer: 1 } } },
      [`${twenty}|${flamer}`]: { options: { lasgun: { flamer: 1 } } },
      [`${twenty}|${plasma}`]: { options: { lasgun: { 'plasma-gun': 1 } } },
    },
    unmatched: [],
  }
  const pick = { spreads: { [ten]: { [flamer]: 1 }, [twenty]: { [flamer]: 0, [plasma]: 2 } } }
  const built = [{ key: 'a248-ec80-fb12-ee06', room: 1, chosen: '6f72-94d9-b0df-e130' }]
  expect(legacyOptionSelections(cadians, pick, () => 0, built, { selection: { id: 'cadians' }, left: [ten] })?.selections).toEqual({
    lasgun: { 'plasma-gun': 2 },
  })
})

// A Warhound Titan's arms: one catalogue group with room for two weapons, first fielded as two vulcan mega-bolters, where
// VS Data gives each arm its own option, the plasma blastgun's arm first fielded with a vulcan in its place (`base`).
const plasmaArm = 'warhound.plasma-blastgun-arm'
const vulcanArm = 'warhound.vulcan-mega-bolter-arm'
const warhound: LegacyOptions[string] = {
  unit: 'titan-legions.warhound-titan',
  base: { options: { [plasmaArm]: { vulcan: 1 } } },
  choices: {},
  unmatched: [],
  slots: {
    arms: [
      { option: plasmaArm, own: 'plasma', takes: { vulcan: 'vulcan', inferno: 'inferno', turbo: 'turbo' } },
      { option: vulcanArm, own: 'vulcan', takes: { plasma: 'plasma', inferno: 'inferno', turbo: 'turbo' } },
    ],
  },
}
const firstArms = (_key: string, option: string) => (option === 'vulcan' ? 2 : 0)

it('swaps one arm of a slotted group and keeps the other its own weapon', () => {
  const pick = { spreads: { arms: { vulcan: 1, turbo: 1 } } }
  expect(legacyOptionSelections(warhound, pick, firstArms, [])?.selections).toEqual({ [plasmaArm]: { turbo: 1 } })
  expect(legacyOptionSelections(warhound, {}, firstArms, [])?.selections).toEqual({ [plasmaArm]: { vulcan: 1 } })
})

it('leaves a slotted pick unread when it holds a weapon no arm takes', () => {
  // Filling the group from the first fielding would read two vulcans and lose the saved weapon.
  expect(legacyOptionSelections(warhound, { spreads: { arms: { laser: 1 } } }, firstArms, [])).toBeNull()
})

it('splits two of one weapon in a slotted group across the arms that take it', () => {
  const pick = { spreads: { arms: { vulcan: 0, turbo: 2 } } }
  expect(legacyOptionSelections(warhound, pick, firstArms, [])?.selections).toEqual({
    [plasmaArm]: { turbo: 1 },
    [vulcanArm]: { turbo: 1 },
  })
})

// A Hekaton Land Fortress's sponsons: one catalogue group with room for two, first fielded as two twin bolt cannons, where
// VS Data swaps one for a twin ion beamer with one option, and both with another whose one choice is two beamers.
const oneSponson = 'hekaton.twin-bolt-cannon'
const bothSponsons = 'hekaton.2-twin-bolt-cannon'
const hekaton: LegacyOptions[string] = {
  unit: 'leagues-of-votann.hekaton-land-fortress',
  choices: {},
  unmatched: [],
  sets: {
    sponsons: [
      { held: { bolt: 2 }, options: {} },
      { held: { beamer: 1, bolt: 1 }, options: { [oneSponson]: { beamer: 1 } } },
      { held: { beamer: 2 }, options: { [bothSponsons]: { 'two-beamers': 1 } } },
    ],
  },
}
const firstSponsons = (_key: string, option: string) => (option === 'bolt' ? 2 : 0)

it('reads two of one weapon in a set group as the one VS Data choice that holds both', () => {
  const both = { spreads: { sponsons: { bolt: 0, beamer: 2 } } }
  expect(legacyOptionSelections(hekaton, both, firstSponsons, [])?.selections).toEqual({ [bothSponsons]: { 'two-beamers': 1 } })
  const one = { spreads: { sponsons: { bolt: 1, beamer: 1 } } }
  expect(legacyOptionSelections(hekaton, one, firstSponsons, [])?.selections).toEqual({ [oneSponson]: { beamer: 1 } })
})

// A Chaos Rhino's wargear: VS Data names the combi-weapon and havoc launcher held together as one choice.
const rhinoWargear = 'rhino.wargear'
const rhino: LegacyOptions[string] = {
  unit: 'world-eaters.chaos-rhino',
  choices: {},
  unmatched: [],
  sets: {
    wargear: [
      { held: {}, options: {} },
      { held: { havoc: 1 }, options: { [rhinoWargear]: { havoc: 1 } } },
      { held: { combi: 1, havoc: 1 }, options: { [rhinoWargear]: { 'combi-and-havoc': 1 } } },
    ],
  },
}

it('reads two weapons held together as the one VS Data choice that names both', () => {
  const pair = { spreads: { wargear: { combi: 1, havoc: 1 } } }
  expect(legacyOptionSelections(rhino, pair, () => 0, [])?.selections).toEqual({ [rhinoWargear]: { 'combi-and-havoc': 1 } })
})

// Upstart Gretchin's melee weapons: the catalogue lets both be held, and VS Data takes one at most, so no row holds both.
const gretchinMelee = 'gretchin.melee-weapons'
const gretchin: LegacyOptions[string] = {
  unit: 'orks.upstart-gretchin',
  choices: {},
  unmatched: [],
  sets: {
    melee: [
      { held: {}, options: {} },
      { held: { ccw: 1 }, options: { [gretchinMelee]: { ccw: 1 } } },
      { held: { squig: 1 }, options: { [gretchinMelee]: { squig: 1 } } },
    ],
  },
}

it('leaves a set group unread where no row holds what it holds', () => {
  expect(legacyOptionSelections(gretchin, { spreads: { melee: { ccw: 1 } } }, () => 0, [])?.selections).toEqual({
    [gretchinMelee]: { ccw: 1 },
  })
  expect(legacyOptionSelections(gretchin, { spreads: { melee: { ccw: 1, squig: 1 } } }, () => 0, [])).toBeNull()
  // A weapon no row holds is never dropped to read the rest.
  expect(legacyOptionSelections(gretchin, { spreads: { melee: { ccw: 1, axe: 1 } } }, () => 0, [])).toBeNull()
})

// Hernkyn Pioneers: one VS Data option holds the ion beamer a heavy weapon set reads, the rollbar searchlight another
// group maps key by key, and a choice the base takes.
const pioneerWargear = 'pioneers.wargear'
const pioneers: LegacyOptions[string] = {
  unit: 'leagues-of-votann.hernkyn-pioneers',
  base: { options: { [pioneerWargear]: { 'magna-coil': 1 } } },
  choices: { 'rollbar|searchlight': { options: { [pioneerWargear]: { searchlight: 1 } } } },
  unmatched: [],
  sets: {
    heavy: [
      { held: {}, options: {} },
      { held: { beamer: 1 }, options: { [pioneerWargear]: { 'ion-beamer': 1 } } },
    ],
  },
}

it('reads the base and a mapped choice beside a set group that shares their VS Data option', () => {
  const searchlight = { choices: { rollbar: 'searchlight' } }
  expect(legacyOptionSelections(pioneers, searchlight, () => 0, [])?.selections).toEqual({
    [pioneerWargear]: { 'magna-coil': 1, searchlight: 1 },
  })
  const both = { choices: { rollbar: 'searchlight' }, spreads: { heavy: { beamer: 1 } } }
  expect(legacyOptionSelections(pioneers, both, () => 0, [])?.selections).toEqual({
    [pioneerWargear]: { 'ion-beamer': 1, 'magna-coil': 1, searchlight: 1 },
  })
})
