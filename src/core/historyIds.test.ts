import { expect, it } from 'vitest'
import { currentFactionIds, historyFaction, historyList } from './historyIds'

// A Space Marines datasheet ID retired-ids.json replaces: a dead ID no served rules version uses.
const retired = 'profile-unit-e0af-67df-9d63-8fb8-7648-0a7c-895d-1d9a'

it('reads a frozen book’s picks through the retired-ID map, and leaves a served rules version’s own picks as saved', () => {
  const read = (catalogueId: string) => historyList({ catalogueId, detachmentIds: [], picks: [{ entryId: retired }] }).picks
  expect({ frozen: read('legacy-profiles~e0af-67df-9d63-8fb8'), served: read('mfm-1-6~e0af-67df-9d63-8fb7') }).toEqual({
    frozen: [{ entryId: 'ce90-be8f-9f47-6641' }],
    served: [{ entryId: retired }],
  })
})

it('names no faction for a sealed entry on a folded book it has no copy of, as before the history reader', () => {
  // The early MFM 1.5 Ultramarines book, which edition-migrations.json folds: only a frozen book falls back to its family.
  const ultramarines = { id: '4029-9237-e8db-af55' }
  const faction = historyFaction(
    { built: { catalogueId: 'legacy-profiles~a603-5039-f08d-e841' }, copied: null },
    new Map([[ultramarines.id, ultramarines]]),
  )
  expect(faction).toBeUndefined()
})

it('reads a favourite saved under a retired or folded rules version’s IDs on the faction served today', () => {
  // A Space Marines favourite saved on MFM 1.6, with a Custodes ally, and one on the folded early MFM 1.5 Ultramarines book.
  const read = (catalogueId: string) =>
    currentFactionIds({
      catalogueId,
      detachmentIds: ['d2dc-693e-b491-b16d'],
      picks: [{ entryId: 'unit', catalogueId: 'mfm-1-6~1f19-6509-d906-ca10' }],
    })
  const served = (catalogueId: string) => ({
    catalogueId,
    detachmentIds: ['d2dc-693e-b491-b16d'],
    picks: [{ entryId: 'unit', catalogueId: '1f19-6509-d906-ca10' }],
  })
  expect([read('mfm-1-6~e0af-67df-9d63-8fb7'), read('legacy-profiles~a603-5039-f08d-e841'), read('e0af-67df-9d63-8fb7')]).toEqual([
    served('e0af-67df-9d63-8fb7'),
    served('4029-9237-e8db-af55'),
    served('e0af-67df-9d63-8fb7'),
  ])
})
