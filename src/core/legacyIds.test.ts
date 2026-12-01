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
