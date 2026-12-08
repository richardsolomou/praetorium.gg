import { expect, it } from 'vitest'
import type { RosterPick } from '../../src/core/roster'
import { rosterFromRow } from '../../src/server/rosterPersistence'
import { rosterIdCandidateOf, rosterIdRewriteOf, unavailablePickBreached, unavailablePickOn } from './rosterIdRewrite'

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
  const stale = row([{ note: 'Hold the line', entryId: RETIRED, nickname: 'Kept' }])
  const found = rosterIdRewriteOf(stale, rosterIdCandidateOf(stale)!, priced)
  expect({ picks: found.rewritten.picks, fields: found.fields, failures: found.failures }).toEqual({
    picks: JSON.stringify([{ note: 'Hold the line', entryId: REPLACEMENT, nickname: 'Kept' }]),
    fields: ['picks'],
    failures: [],
  })
})

it('passes a pick whose moved choice the maps turn into a spread after its note, which the reader orders first', () => {
  // The Kill Tank's old rokkit launcha choice, which roster-migrations.json counts twice as a spread.
  const key = 'bede-984a-c688-c3ca/db6a-f4c0-ff50-0154'
  const stale = row([{ entryId: '331d-9059-d87-480', choices: { [key]: '5113-76ee-1ef7-8ade' }, note: 'Kept' }])
  const found = rosterIdRewriteOf(stale, rosterIdCandidateOf(stale)!, priced)
  expect({ fields: found.fields, failures: found.failures }).toEqual({ fields: ['picks'], failures: [] })
})

it('rewrites nothing on a row that holds only current IDs', () => {
  expect(rosterIdCandidateOf(row([{ entryId: REPLACEMENT }]))).toBeNull()
})

it('stores a pick a conversion cannot field with the IDs the new book moves, and flags one still holding a retired ID', () => {
  // Read under the retired rules version the maps leave the ID as saved; the converted list sits on the plain book.
  const stored: RosterPick = { note: 'Hold the line', entryId: RETIRED, nickname: 'Kept' }
  const outgoing = unavailablePickOn(stored, 'book', 'retired~book')
  expect(outgoing).toEqual({ note: 'Hold the line', entryId: REPLACEMENT, nickname: 'Kept' })
  expect(unavailablePickBreached(outgoing, stored, 'book')).toBe(false)
  expect(unavailablePickBreached(stored, stored, 'book')).toBe(true)
  expect(unavailablePickBreached({ ...outgoing, nickname: 'Changed' }, stored, 'book')).toBe(true)
})
