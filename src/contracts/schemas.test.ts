import { expect, it } from 'vitest'
import {
  collectionCountsAsSchema,
  createGroupSchema,
  datasheetSchema,
  favouriteDatasheetSchema,
  heldListBookSchema,
  pushDeviceForgetSchema,
  saveRosterSchema,
  saveUnitLoadoutSchema,
  updateGroupSchema,
} from './schemas'

const roster = { name: 'Army', catalogueId: 'necrons', detachmentIds: [], disposition: null, limit: 2000, picks: [], prep: null }

it('keeps a custom points budget beside the battle size', () => {
  expect(saveRosterSchema.parse({ ...roster, pointsBudget: 1500 })).toMatchObject({ limit: 2000, pointsBudget: 1500 })
})

it('saves a budget equal to the battle size as the standard total', () => {
  expect(saveRosterSchema.parse({ ...roster, pointsBudget: 2000 }).pointsBudget).toBeNull()
})

it('leaves an unstated budget unstated, so a save from an older client keeps the stored one', () => {
  expect(saveRosterSchema.parse(roster)).not.toHaveProperty('pointsBudget')
})

it.each([499, 10_001, 1500.5])('refuses a %s-point budget', (pointsBudget) => {
  expect(saveRosterSchema.safeParse({ ...roster, pointsBudget }).success).toBe(false)
})

it('refuses a custom budget for a battle size with a fixed points total', () => {
  expect(saveRosterSchema.safeParse({ ...roster, limit: 600, pointsBudget: 750 }).success).toBe(false)
})

it('saves an optional group left empty, as an import that drops its default does', () => {
  const picks = [{ entryId: 'squad', choices: { 'squad/weapon': '' } }]
  expect(saveRosterSchema.safeParse({ ...roster, picks }).success).toBe(true)
})

it('keeps a save on a rules version that folded into the current one on its own rules version, for the server to refuse', () => {
  expect(saveRosterSchema.parse({ ...roster, catalogueId: 'current-rosters~2261-79a5-19d9-1668' }).catalogueId).toBe(
    'current-rosters~2261-79a5-19d9-1668',
  )
})

it('stores a loadout sent with a retired datasheet ID as its replacement, keeping the rest as sent', () => {
  // A Marine codex datasheet ID retired-ids.json replaces, and its replacement: an older client still sends the first.
  const retired = 'profile-unit-4eef-e313-1eea-94a6-d358-df4a-1c2f-4bff'
  const replacement = '287a-5c60-5a7e-80a8'
  const sent = saveUnitLoadoutSchema.parse({
    id: '00000000-0000-4000-8000-000000000000',
    name: 'Vanguard',
    catalogueId: 'book',
    pick: { entryId: retired, nickname: 'Kept' },
    joined: [{ entryId: retired, attachedTo: 0 }],
  })
  expect({ pick: sent.pick, joined: sent.joined }).toEqual({
    pick: { entryId: replacement, nickname: 'Kept' },
    joined: [{ entryId: replacement, attachedTo: 0 }],
  })
})

it('reads the book of a list a client still holds under a retired or folded ID as the current one', () => {
  // An Imperial Fists book ID retired-ids.json replaces, and the early MFM 1.5 Ultramarines book edition-migrations.json
  // folds: a device can still hold a list saved under either.
  expect(['23d7-91c9-24dc-263a', 'legacy-profiles~a603-5039-f08d-e841'].map((book) => heldListBookSchema.parse(book))).toEqual([
    '5d6e-fd3-330a-11dd',
    '4029-9237-e8db-af55',
  ])
})

it('reads the family of a frozen book no fold covers as the current one, keeping its rules version', () => {
  // The Space Marines book of the early MFM 1.5 snapshot, which book-names.json names and no fold covers; retired-ids.json
  // replaces its family.
  expect(heldListBookSchema.parse('legacy-profiles~e0af-67df-9d63-8fb8')).toBe('legacy-profiles~e0af-67df-9d63-8fb7')
})

it('forgets a push device by its token, or without one once the shell no longer gives it', () => {
  expect(pushDeviceForgetSchema.parse({ token: 'ExponentPushToken[device]' })).toEqual({ token: 'ExponentPushToken[device]' })
  expect(pushDeviceForgetSchema.parse({})).toEqual({})
})

it('refuses a group left open by a page from before every group became private, and takes one that asks for nothing wider', () => {
  const group = { name: 'Friday', description: '' }
  for (const schema of [createGroupSchema, updateGroupSchema]) {
    const accepts = (door: object) => schema.safeParse({ ...group, token: 'group-token', ...door }).success
    expect(accepts({})).toBe(true)
    expect(accepts({ visibility: 'private', admission: 'automatic' })).toBe(true)
    expect(accepts({ visibility: 'private', admission: 'approval' })).toBe(false)
    expect(accepts({ visibility: 'public', admission: 'automatic' })).toBe(false)
  }
})

it('reads, collects and favourites a unit whose VS Data ID is longer than a catalogue ID', () => {
  const entryId = 'vs:adeptus-custodes.custodian-guard-sodality-with-pyrithite-spears'
  expect(datasheetSchema.safeParse({ catalogueId: 'custodes', entryId }).success).toBe(true)
  expect(collectionCountsAsSchema.safeParse({ entryId, countsAs: [entryId] }).success).toBe(true)
  expect(favouriteDatasheetSchema.safeParse({ entryId, favourite: true }).success).toBe(true)
})
