import { expect, it } from 'vitest'
import { textFactsOfVsData } from '../shared/vsDataEffects'
import { fieldedUnits, stratagemReservePicker } from './battleUnits'

it('matches one reserve target alternative and keeps its supporting unit on the table', () => {
  const { reserveTargets, reserveSelection } = textFactsOfVsData({
    reserves: { enters: { to: 'friendly', recipientKeywords: ['ARMIGER', 'SCOUT'] } },
    stratagemTarget: {
      oneOf: [
        { count: 2, upTo: true, keywords: ['SCOUT'] },
        {
          allOf: [
            { count: 1, keywords: ['TITANIC'] },
            { count: 1, atLeast: true, keywords: ['ARMIGER'] },
          ],
        },
      ],
    },
  })
  const army = fieldedUnits(
    ['Scout', 'Scout', 'Scout', 'Armiger', 'Armiger', 'Titanic'].map((name, at) => ({
      key: String(at),
      name,
      models: 1,
      points: 100,
      keywords: [name.toUpperCase()],
    })),
  )
  const card = { reserves: 'to-reserves' as const, reserveTargets, reserveSelection }
  const picker = stratagemReservePicker(army, card)
  expect(picker.units.map(({ key }) => key)).toEqual(['0', '1', '2', '3', '4'])
  expect(picker.allows?.(['0'], true)).toBe(true)
  expect(picker.allows?.(['0', '1'], true)).toBe(true)
  expect(picker.allows?.(['0', '1', '2'], false)).toBe(false)
  expect(picker.allows?.(['0', '3'], false)).toBe(false)
  expect(picker.allows?.(['3'], true)).toBe(true)
  expect(picker.allows?.(['3', '4'], true)).toBe(true)
  expect(stratagemReservePicker(army.slice(0, -1), card).units.map(({ key }) => key)).toEqual(['0', '1', '2'])
})
