import { describe, expect, it } from 'vitest'
import type { VsPick } from '../../src/core/roster'
import { firstDifference, migratedPicks, migrationSchema, rewriteOf, sheetOf, shown } from './savedPickMigration'

describe('the migration gate', () => {
  it('reads past the IDs and order a VS pick spells differently', () => {
    const catalogue = { keywords: ['INFANTRY', 'GRENADES'], weapons: [{ id: 'a1', name: 'Bolt rifle', slug: 'bolt' }, { name: 'Fists' }] }
    const vs = {
      weapons: [{ name: 'Fists' }, { id: 'vs.bolt', name: 'Bolt rifle', referenceRoute: '/x' }],
      keywords: ['GRENADES', 'INFANTRY'],
    }
    expect(firstDifference(shown(catalogue), shown(vs))).toBeNull()
  })

  it('finds a change a player would see, with where it is', () => {
    const before = shown({ damage: { 'melee against Land Raider': '1.200' }, rules: ['Oath of Moment'] })
    expect(firstDifference(before, shown({ damage: { 'melee against Land Raider': '1.500' }, rules: ['Oath of Moment'] }))).toEqual({
      path: 'damage.melee against Land Raider',
      before: '1.200',
      after: '1.500',
    })
    expect(
      firstDifference(before, shown({ damage: { 'melee against Land Raider': '1.200' }, rules: ['Oath of Moment', 'Lone Operative'] })),
    ).toMatchObject({ path: 'rules', before: [], after: ['"Lone Operative"'] })
  })

  it('counts ability words apart from the rest of the sheet', () => {
    const before = sheetOf({ abilities: [{ name: 'Deep Strike', description: 'BSData words' }] })
    const after = sheetOf({ abilities: [{ name: 'Deep Strike', description: 'VS Data words' }] })
    expect(firstDifference(before.sheet, after.sheet)).toBeNull()
    expect(before.words).not.toBe(after.words)
    expect(firstDifference(before.sheet, sheetOf({ abilities: [{ name: 'Scouts', description: 'BSData words' }] }).sheet)).not.toBeNull()
  })
})

describe('the migrated rows', () => {
  const vs = { models: { trooper: 5 }, options: [] } as unknown as VsPick
  const stored = JSON.stringify([
    { entryId: 'a', choices: { x: 1 } },
    { entryId: 'b', vs: { models: { other: 1 } } },
    { entryId: 'c', warlord: true },
  ])
  const migration = migrationSchema.parse({
    rosterId: 'r',
    userId: 'u',
    updatedAt: 7,
    catalogueId: 'book',
    detachmentId: 'd',
    borrowedDetachmentId: null,
    stored,
    migrated: migratedPicks(stored, new Map([[2, vs]])),
  })

  it('adds a vs to the picks it found alone, keeping every other field and the stored order', () => {
    expect(JSON.parse(migration.migrated)).toEqual([
      { entryId: 'a', choices: { x: 1 } },
      { entryId: 'b', vs: { models: { other: 1 } } },
      { entryId: 'c', warlord: true, vs },
    ])
  })

  it('restores exactly what it wrote, only over what it wrote', () => {
    const sent = rewriteOf(migration, 'stored')
    const restored = rewriteOf(migration, 'migrated')
    expect([sent.read.picks, sent.picks]).toEqual([stored, migration.migrated])
    expect([restored.read.picks, restored.picks]).toEqual([migration.migrated, stored])
    expect({ ...restored, read: sent.read, picks: sent.picks }).toEqual(sent)
  })
})
