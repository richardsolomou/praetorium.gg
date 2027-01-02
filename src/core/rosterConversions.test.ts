import { expect, it } from 'vitest'
import { rosterPickSchema } from './pickSchemas'
import { rosterConversionsSchema } from './rosterConversions'

it('sends every entry ID a saved pick can hold, so a long one cannot stop a batch midway', () => {
  // The longest entry ID a saved pick accepts, as a unit only VS Data defines can be.
  const entryId = `vs:${'a'.repeat(253)}`
  const repick = { units: [{ entryId }], enhancements: [], wargear: [], detachments: [], warlord: null }
  const record = { pointsBefore: 0, pointsAfter: 0, dispositionBefore: null, dispositionAfter: null, repick, points: [], carried: [] }
  const row = { rosterId: 'list', userId: 'player', updatedAt: 1, catalogueId: 'cat', detachmentIds: [], borrowedDetachmentId: null }
  expect([
    rosterPickSchema.safeParse({ entryId }).success,
    rosterConversionsSchema.safeParse([{ ...row, disposition: null, picks: '[]', record }]).success,
  ]).toEqual([true, true])
})
