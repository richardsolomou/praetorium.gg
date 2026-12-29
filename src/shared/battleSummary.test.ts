import { describe, expect, it } from 'vitest'
import { seatFaction, type BattleFaction } from './battleSummary'
import { historyFaction } from '../core/historyIds'

const imperialFists: BattleFaction = { id: '5d6e-fd3-330a-11dd', slug: 'imperial-fists', displayName: 'Imperial Fists', icon: null }

describe('the army a battle fielded', () => {
  it('names a list fielded under a retired catalogue id by the faction that id moved to', () => {
    const faction = seatFaction(
      { built: { catalogueId: '23d7-91c9-24dc-263a' }, copied: null },
      new Map([[imperialFists.id, imperialFists]]),
    )

    expect(faction?.displayName).toBe('Imperial Fists')
  })
})

describe('the army a battle fielded on a rules version folded since', () => {
  const ultramarines: BattleFaction = { id: '4029-9237-e8db-af55', slug: 'ultramarines', displayName: 'Ultramarines', icon: null }
  const edition = { id: 'legacy-profiles', name: 'MFM 1.5', status: 'retired' as const }

  it('names it by its copy’s current faction, under the edition the battle recorded', () => {
    // The early MFM 1.5 Ultramarines book, which edition-migrations.json folds into the current one.
    const book = 'legacy-profiles~a603-5039-f08d-e841'
    const faction = seatFaction(
      { built: { catalogueId: book, edition }, copied: { catalogueId: book, detachmentIds: [] } },
      new Map([[ultramarines.id, ultramarines]]),
    )
    expect(faction).toMatchObject({ displayName: 'Ultramarines', edition })
  })

  it('finds its battle faction, Detachments included, for a stratagem link', () => {
    const book = 'legacy-profiles~a603-5039-f08d-e841'
    const detachments = [{ name: 'Gladius Task Force' }]
    const listed = { ...ultramarines, detachments }
    const found = historyFaction(
      { built: { catalogueId: book }, copied: { catalogueId: book, detachmentIds: [] } },
      new Map([[listed.id, listed]]),
    )
    expect(found?.detachments).toEqual(detachments)
  })
})

describe('the army a battle fielded on a frozen book no fold covers', () => {
  const spaceMarines: BattleFaction = { id: 'e0af-67df-9d63-8fb7', slug: 'space-marines', displayName: 'Space Marines', icon: null }
  const edition = { id: 'legacy-profiles', name: 'MFM 1.5', status: 'retired' as const }

  it('names it by its current family’s faction, under the edition the battle recorded', () => {
    // The Space Marines book of the early MFM 1.5 snapshot, which no fold covers and retired-ids.json replaces.
    const book = 'legacy-profiles~e0af-67df-9d63-8fb8'
    const faction = seatFaction(
      { built: { catalogueId: book, edition }, copied: { catalogueId: book, detachmentIds: [] } },
      new Map([[spaceMarines.id, spaceMarines]]),
    )
    expect(faction).toMatchObject({ displayName: 'Space Marines', edition })
  })
})
