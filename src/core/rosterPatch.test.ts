import { expect, it } from 'vitest'
import { patchedPicks } from './rosterPatch'

const transported = [{ entryId: 'escort' }, { entryId: 'transport' }, { entryId: 'passengers', embarkedIn: 1 }]

it('keeps a passenger in its transport once an entry before them is removed', () => {
  expect(patchedPicks(transported, { remove: [1] })).toEqual({
    picks: [{ entryId: 'transport' }, { entryId: 'passengers', embarkedIn: 0 }],
  })
})

it('refuses a passenger left embarked in a transport the patch removes', () => {
  expect(patchedPicks(transported, { remove: [2] })).toEqual({
    refused: 'Entry 3 starts embarked in entry 2, which the patch removes; remove it too, or change its embarkedIn.',
  })
})

it('renumbers a passenger in an added transport whose position before removal passes 99', () => {
  const full = Array.from({ length: 100 }, () => ({ entryId: 'infantry' }))
  const patched = patchedPicks(full, { remove: [1], add: [{ entryId: 'transport' }, { entryId: 'passengers', embarkedIn: 100 }] })
  expect('picks' in patched && patched.picks.slice(-2)).toEqual([{ entryId: 'transport' }, { entryId: 'passengers', embarkedIn: 99 }])
})
