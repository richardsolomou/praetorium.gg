import { expect, it } from 'vitest'
import { takenTogether } from './optionKeyPaths'

const built = (entries: Record<string, [number, string[]]>) => (choice: string) => {
  const found = entries[choice]
  return found && { room: found[0], options: new Set(found[1]) }
}

it('never takes together an option and one beneath another option of the same pick-one choice', () => {
  expect(takenTogether('wargear|shield', 'wargear/loadout/melee|fist', built({ wargear: [1, ['shield', 'loadout']] }))).toBe(false)
})

it('takes together options of two choices beneath the same option', () => {
  expect(
    takenTogether('wargear/loadout/pistol|volkite', 'wargear/loadout/melee|sword', built({ wargear: [1, ['shield', 'loadout']] })),
  ).toBe(true)
})

it('takes together options of two independent choices', () => {
  expect(takenTogether('pistol|shield', 'melee|fist', built({ pistol: [1, ['shield']], melee: [1, ['fist']] }))).toBe(true)
})

it('takes together options beneath two options of a choice that holds several', () => {
  expect(takenTogether('kit/grenades/type|krak', 'kit/blades/type|knife', built({ kit: [3, ['grenades', 'blades']] }))).toBe(true)
})

it('takes together an option of a choice and one in a group inside it', () => {
  expect(takenTogether('kit|sword', 'kit/extras|bomb', built({ kit: [1, ['sword', 'axe']] }))).toBe(true)
})
