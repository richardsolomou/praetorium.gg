import { expect, it } from 'vitest'
import { saveRosterSchema } from '../../contracts/schemas'
import type { RosterPick } from '../../core/roster'
import { requireReviewedRoster } from './reviewedRoster'

const original = saveRosterSchema.parse({
  id: 'army',
  name: '',
  catalogueId: 'cat',
  detachmentIds: ['one'],
  disposition: null,
  limit: 2000,
  picks: [],
  prep: null,
})

it('compares automatic names with the actual saved draft', () => {
  expect(() => requireReviewedRoster({ ...original, name: 'Generated name', automaticName: true, updatedAt: 4 }, original)).not.toThrow()
})

it.each([null, undefined, {}])('refuses a deleted or malformed baseline %s', (current) => {
  expect(() => requireReviewedRoster(current, original)).toThrow('changed after your review')
})

it('refuses a changed nonempty preparation even when the review used the empty default', () => {
  expect(() =>
    requireReviewedRoster({ ...original, prep: { stratagems: [], secondaries: [{ key: 'card', name: 'Selected card' }] } }, original),
  ).toThrow('changed after your review')
})

it.each([false, true])('compares null and default-empty preparation symmetrically (reverse=%s)', (reverse) => {
  const empty = { ...original, prep: { stratagems: [], secondaries: [], reminders: [], remindersEnabled: true } }
  expect(() => requireReviewedRoster(reverse ? empty : original, reverse ? original : empty)).not.toThrow()
})

it('refuses an explicit disabled-reminders preparation after an enabled-default review', () => {
  expect(() =>
    requireReviewedRoster({ ...original, prep: { stratagems: [], secondaries: [], remindersEnabled: false } }, original),
  ).toThrow('changed after your review')
})

it('refuses a retained roster after reviewing the same content on current rules', () => {
  const current = saveRosterSchema.parse({
    ...original,
    catalogueId: 'current-rosters~2261-79a5-19d9-1668',
    detachmentIds: ['3caf-c168-c372-51b1'],
  })
  expect(() => requireReviewedRoster({ ...current, catalogueId: 'legacy-rosters~2261-79a5-19d9-1668' }, current)).toThrow(
    'changed after your review',
  )
})

it('reads a pick served a translation as the VS pick the server keeps in its place', () => {
  const vs = { models: { trooper: 5 }, options: {} }
  const served: RosterPick = { entryId: 'squad', translatedVs: vs }
  expect(() => requireReviewedRoster({ ...original, picks: [{ entryId: 'squad', vs }] }, { ...original, picks: [served] })).not.toThrow()
})

it('names what makes a reviewed roster unsaveable instead of reporting a change', () => {
  expect(() => requireReviewedRoster(original, { ...original, name: 'x'.repeat(1000) })).toThrow("can't be saved as it is: name")
})
