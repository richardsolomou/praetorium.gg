import { expect, it } from 'vitest'
import { longestFirst, packShards } from './integrationShards'

const isolated = (file: string) => ({ file, project: 'isolated', isolated: true })
const reader = (file: string) => ({ file, project: 'readers', isolated: false })
const files = (suites: readonly { file: string }[]) => suites.map(({ file }) => file)

it('gives every suite to exactly one machine, one without a recorded time included', () => {
  const suites = [...['a', 'b', 'c', 'd', 'new'].map(isolated), ...['r', 's'].map(reader)]
  const shards = packShards(suites, { a: 9, b: 7, c: 5, d: 1, r: 2, s: 3 }, 3)
  expect(files(shards.flat()).toSorted()).toEqual(files(suites).toSorted())
})

it('balances machines by recorded time, not by how many suites each runs', () => {
  const shards = packShards(['long', 'a', 'b', 'c'].map(isolated), { long: 60, a: 18, b: 19, c: 20 }, 2)
  expect(shards.map(files)).toEqual([['long'], ['c', 'b', 'a']])
})

it('keeps suites that share a loaded snapshot on one machine and side by side', () => {
  const suites = [reader('r'), isolated('long'), reader('s'), isolated('short')]
  const durations = { r: 5, s: 6, long: 50, short: 2 }
  expect(packShards(suites, durations, 2).map(files)).toEqual([['long'], ['s', 'r', 'short']])
  expect(files(longestFirst(suites, durations))).toEqual(['long', 's', 'r', 'short'])
})

it('leaves a machine empty when a change selects fewer suites than machines', () => {
  expect(packShards([isolated('only')], {}, 2).map(files)).toEqual([['only'], []])
})
