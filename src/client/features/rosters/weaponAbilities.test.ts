import { expect, it } from 'vitest'
import { combatKeyword } from '../../../core/combatKeywords'
import { weaponStatsSchema } from '../../../core/customUnits'
import { amountOf, ANTI_TARGETS, antiOf, NUMBERED_ABILITIES, PLAIN_ABILITIES, withAmount, withAnti } from './weaponAbilities'

it('offers only abilities the simulator reads and the stored list takes', () => {
  const offered = [
    ...PLAIN_ABILITIES.map(({ name }) => name),
    ...NUMBERED_ABILITIES.flatMap(({ name, amounts = [] }) => amounts.map((amount) => `${name} ${amount}`)),
    ...ANTI_TARGETS.map((target) => `Anti-${target} 4+`),
  ]
  expect(offered.filter((name) => !combatKeyword(name) || !weaponStatsSchema.safeParse({ keywords: [name] }).success)).toEqual([])
})

it('changes the ability a weapon has in its place, however its datasheet spells it, and keeps each Anti apart', () => {
  const printed = ['BLAST', 'SUSTAINED HITS D3', 'ANTI-VEHICLE 4+']
  expect([amountOf(printed, 'Blast'), amountOf(printed, 'Sustained Hits'), amountOf(printed, 'Melta')]).toEqual(['1', 'D3', undefined])
  expect(withAmount(printed, 'Sustained Hits', '1')).toEqual(['BLAST', 'Sustained Hits 1', 'ANTI-VEHICLE 4+'])
  const both = withAnti(printed, 'Monster', 3)
  expect(antiOf(both).map(({ target, roll }) => [target, roll])).toEqual([
    ['vehicle', 4],
    ['monster', 3],
  ])
  expect(withAnti(both, 'Vehicle', undefined)).toEqual(['BLAST', 'SUSTAINED HITS D3', 'Anti-Monster 3+'])
})
