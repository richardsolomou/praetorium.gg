import { expect, it } from 'vitest'
import type { rosterFromRow } from '../../src/server/rosterPersistence'
import { rosterIdRewriteOf } from './rosterIdRewrite'

// A Marine codex datasheet ID retired-ids.json replaces, and its replacement.
const RETIRED = 'profile-unit-4eef-e313-1eea-94a6-d358-df4a-1c2f-4bff'
const REPLACEMENT = '287a-5c60-5a7e-80a8'

const row = (picks: unknown[]) =>
  ({
    id: 'roster',
    userId: 'player',
    name: 'Army',
    automaticName: false,
    catalogueId: 'book',
    detachmentId: '[]',
    disposition: null,
    limit: 2_000,
    pointsBudget: null,
    picks: JSON.stringify(picks),
    prep: null,
    tags: '[]',
    waivedRules: '[]',
    optionalRules: '[]',
    borrowedDetachmentId: null,
    baseRosterId: null,
    copiedFromRosterId: null,
    locked: false,
    archived: false,
    sharingDeclined: false,
    printedDefaults: true,
    visibility: 'private',
    source: 'editable',
    createdAt: 1,
    updatedAt: 2,
  }) as Parameters<typeof rosterFromRow>[0]

const priced = () => 'priced alike'

it('rewrites a stale stored row to the ID the maps give, keeping its other fields as stored', () => {
  const found = rosterIdRewriteOf(row([{ note: 'Hold the line', entryId: RETIRED, nickname: 'Kept' }]), priced)
  expect({ picks: found?.rewritten.picks, fields: found?.fields, failures: found?.failures }).toEqual({
    picks: JSON.stringify([{ note: 'Hold the line', entryId: REPLACEMENT, nickname: 'Kept' }]),
    fields: ['picks'],
    failures: [],
  })
})

it('rewrites nothing on a row that holds only current IDs', () => {
  expect(rosterIdRewriteOf(row([{ entryId: REPLACEMENT }]), priced)).toBeNull()
})
