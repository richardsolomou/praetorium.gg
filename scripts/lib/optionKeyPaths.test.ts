import { expect, it } from 'vitest'
import { takenTogether } from './optionKeyPaths'

const rooms = (entries: Record<string, number>) => (choice: string) => entries[choice]

it('never takes together an option and one beneath another option of the same pick-one choice', () => {
  expect(takenTogether('wargear|shield', 'wargear/loadout/melee|fist', rooms({ wargear: 1, 'wargear/loadout/melee': 1 }))).toBe(false)
})

it('takes together options of two choices beneath the same option', () => {
  expect(takenTogether('wargear/loadout/pistol|volkite', 'wargear/loadout/melee|sword', rooms({ wargear: 1 }))).toBe(true)
})

it('takes together options of two independent choices', () => {
  expect(takenTogether('pistol|shield', 'melee|fist', rooms({ pistol: 1, melee: 1 }))).toBe(true)
})

it('takes together options beneath two options of a choice that holds several', () => {
  expect(takenTogether('kit/grenades/type|krak', 'kit/blades/type|knife', rooms({ kit: 3 }))).toBe(true)
})
