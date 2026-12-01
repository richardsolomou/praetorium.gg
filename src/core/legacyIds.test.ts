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
  expect(legacyOptionSelections(captain, pick, () => 0)?.selections).toEqual({ 'captain-master-crafted-bolter': { 'relic-shield': 1 } })
})

it('reads a key in a group inside a choice the pick holds', () => {
  const kit: LegacyOptions[string] = {
    unit: 'synthetic.unit',
    choices: { 'kit|sword': { options: { kit: { sword: 1 } } }, 'kit/extras|bomb': { options: { extras: { bomb: 1 } } } },
    unmatched: [],
  }
  expect(legacyOptionSelections(kit, { choices: { kit: 'sword', 'kit/extras': 'bomb' } }, () => 0)?.selections).toEqual({
    kit: { sword: 1 },
    extras: { bomb: 1 },
  })
})
