import { expect, it } from 'vitest'
import { playsStratagem, sideStratagems } from './sideStratagems'

it('gives a card two allies share to both, and an ally’s own card to them alone', () => {
  const card = (key: string) => ({ key, name: key, cp: 1, limit: 'phase' as const })
  const [shared, firstOnly, own, core] = sideStratagems(
    [
      { detachments: ['Warhost', 'Seer Council'], stratagems: [card('shared'), card('first')] },
      { detachments: ['Warhost'], stratagems: [card('shared')] },
      { detachments: ['Ynnari'], stratagems: [card('own')] },
    ],
    [card('core')],
  )
  const players = (stratagem: typeof shared) =>
    [['Warhost', 'Seer Council'], ['Warhost'], ['Ynnari']].map((names) => playsStratagem(stratagem!, names))
  expect(players(shared)).toEqual([true, true, false])
  expect(players(firstOnly)).toEqual([true, false, false])
  expect(players(own)).toEqual([false, false, true])
  expect(players(core)).toEqual([true, true, true])
})
