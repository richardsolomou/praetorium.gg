import { expect, it } from 'vitest'
import { isTopFinish, recordBand, recordLabel, recordRank } from './tournamentRecord'

it('reads each source’s way of writing a record as one label and band', () => {
  expect(['W5 L0 D0', 'W4 L0 D1', '3–2', 'DQ'].map((record) => [recordLabel(record), recordBand(record)])).toEqual([
    ['5–0', ['undefeated']],
    ['4–0–1', ['undefeated']],
    ['3–2', ['more-losses']],
    ['DQ', []],
  ])
})

it('orders a full undefeated run before a single win, then by losses', () => {
  const records = ['DQ', 'W3 L2 D0', 'W4 L1 D0', 'W1 L0 D0', 'W5 L0 D0']
  expect(records.toSorted((left, right) => recordRank(left) - recordRank(right))).toEqual(records.toReversed())
})

it('leaves a player who left early, a second loss and a small event out of the top finishes', () => {
  expect([isTopFinish('W4 L1 D0', 16), isTopFinish('W1 L0 D0', 40), isTopFinish('W4 L2 D0', 40), isTopFinish('W5 L0 D0', 12)]).toEqual([
    true,
    false,
    false,
    false,
  ])
})
