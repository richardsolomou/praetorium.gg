import { describe, expect, it } from 'vitest'
import type { VsPick } from '../../src/core/roster'
import { acceptsOf, differences, migratedPicks, migrationSchema, settle, sheetOf, shown } from './savedPickMigration'

describe('the migration gate', () => {
  it('reads past the IDs and order a VS pick spells differently', () => {
    const catalogue = { keywords: ['INFANTRY', 'GRENADES'], weapons: [{ id: 'a1', name: 'Bolt rifle', slug: 'bolt' }, { name: 'Fists' }] }
    const vs = {
      weapons: [{ name: 'Fists' }, { id: 'vs.bolt', name: 'Bolt rifle', referenceRoute: '/x' }],
      keywords: ['GRENADES', 'INFANTRY'],
    }
    expect(differences(shown(catalogue), shown(vs))).toEqual([])
  })

  it('finds a change a player would see, with where it is', () => {
    const before = shown({ damage: { 'melee against Land Raider': '1.200' }, rules: ['Oath of Moment'] })
    expect(
      differences(before, shown({ damage: { 'melee against Land Raider': '1.500' }, rules: ['Oath of Moment', 'Lone Operative'] })),
    ).toEqual([
      { path: 'damage.melee against Land Raider', before: '1.200', after: '1.500' },
      { path: 'rules', before: [], after: ['"Lone Operative"'] },
    ])
  })

  it('counts ability words apart from the rest of the sheet', () => {
    const before = sheetOf({ abilities: [{ name: 'Deep Strike', description: 'BSData words' }] })
    const after = sheetOf({ abilities: [{ name: 'Deep Strike', description: 'VS Data words' }] })
    expect(differences(before.sheet, after.sheet)).toEqual([])
    expect(before.words).not.toBe(after.words)
    expect(differences(before.sheet, sheetOf({ abilities: [{ name: 'Scouts', description: 'BSData words' }] }).sheet)).not.toEqual([])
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
})

describe('settling which picks migrate', () => {
  const vs = {} as VsPick
  const pick = (points = 10, rules = ['Oath of Moment'], damage = '1.000', target = '3+') => ({
    points,
    legality: {},
    simulator: { damage, rules, target },
    sheet: {},
  })
  const read = (list: string, ...picks: ReturnType<typeof pick>[]) => ({ list, picks })
  const before = read('list', pick(), pick(), pick())
  const all = new Map([
    [0, vs],
    [1, vs],
  ])
  const everything = acceptsOf(['simulator', 'sheet'])

  it('never migrates a pick that moves its points, whatever is accepted', async () => {
    const reads = (found: ReadonlyMap<number, VsPick>) => read('list', pick(found.has(0) ? 15 : 10), pick(), pick())
    const settled = await settle(before, all, async (found) => reads(found), everything)
    expect([...settled.found.keys()]).toEqual([1])
    expect(settled.dropped).toEqual(new Map([[0, 'points']]))
  })

  it('keeps every pick of a list when a pick left on its catalogue choices moves', async () => {
    const reads = (found: ReadonlyMap<number, VsPick>) => read('list', pick(), pick(), pick(found.has(1) ? 20 : 10))
    const settled = await settle(before, all, async (found) => reads(found), everything)
    expect(settled.found.size).toBe(0)
    expect(new Set(settled.dropped.values())).toEqual(new Set(['another pick, points']))
  })

  it('keeps every pick of a list whose own points or errors move', async () => {
    const settled = await settle(before, all, async () => read('list moved', pick(), pick(), pick()), everything)
    expect(settled.found.size).toBe(0)
    expect(new Set(settled.dropped.values())).toEqual(new Set(['list']))
  })

  it('lets through only the fields a review accepts, and names each', async () => {
    const reads = (found: ReadonlyMap<number, VsPick>) =>
      read(
        'list',
        pick(10, found.has(0) ? ['Oath of Moment', 'Lone Operative'] : undefined),
        pick(10, undefined, found.has(1) ? '2.000' : undefined),
        pick(10, found.has(2) ? ['Lone Operative'] : undefined, undefined, found.has(2) ? '4+' : undefined),
      )
    const three = new Map([...all, [2, vs]])
    const settled = await settle(before, three, async (found) => reads(found), acceptsOf(['simulator.rules']))
    expect([...settled.found.keys()]).toEqual([0])
    expect(settled.accepted).toEqual(new Map([[0, ['simulator (rules)']]]))
    // A rule change never carries the target change after it through.
    expect(settled.dropped).toEqual(
      new Map([
        [1, 'simulator (damage)'],
        [2, 'simulator (target)'],
      ]),
    )
    expect(() => acceptsOf(['points'])).toThrow()
    expect(() => acceptsOf(['legality.models'])).toThrow()
  })
})

describe('settling a pick by its Enhancements and upgrades', () => {
  const vs = {} as VsPick
  type Special = { name: string; vsDataId?: string }
  const special = (name: string, vsDataId?: string): Special => (vsDataId ? { name, vsDataId } : { name })
  const legality = ({ enhancements = [], upgrades = [], toggles = ['Warlord'] }: Partial<Record<string, unknown[]>>) =>
    shown({ models: 1, toggles, enhancements, upgrades })
  const read = (legal: unknown) => ({ list: 'list', picks: [{ points: 10, legality: legal, simulator: {}, sheet: {} }] })
  const migrates = async (before: unknown, after: unknown) =>
    (await settle(read(before), new Map([[0, vs]]), async () => read(after), acceptsOf([]))).found.has(0)

  it.each([
    ['one record BSData and VS Data spell differently', [special('Cyber Familiar', 'x')], [special('Cyber-familiar', 'x')]],
    ['the same name where only one side resolves a record', [special('Osseus Key')], [special('Osseus Key', 'x')]],
  ])('migrates %s', async (_, before, after) => {
    expect(await migrates(legality({ enhancements: before }), legality({ enhancements: after }))).toBe(true)
    expect(await migrates(legality({ upgrades: before }), legality({ upgrades: after }))).toBe(true)
  })

  it.each([
    ['another record of the same name', { enhancements: [special('Osseus Key', 'x')] }, { enhancements: [special('Osseus Key', 'y')] }],
    [
      'another name where only one side resolves a record',
      { enhancements: [special('Thief of Secrets')] },
      { enhancements: [special('The Thief of Secrets', 'x')] },
    ],
    [
      'an Enhancement that becomes an upgrade',
      { enhancements: [special('Furious Assault (Upgrade)', 'x')] },
      { upgrades: [special('Furious Assault', 'x')] },
    ],
    ['an Enhancement it gains', {}, { enhancements: [special('Storm of Whispers', 'x')] }],
    ['an Enhancement it loses', { enhancements: [special('Storm of Whispers', 'x')] }, {}],
    ['bare names that differ', { enhancements: ['Cyber Familiar'] }, { enhancements: ['Cyber-familiar'] }],
    ['a Warlord toggle it loses', { toggles: ['Warlord'] }, { toggles: [] }],
  ])('holds %s', async (_, before, after) => {
    expect(await migrates(legality(before), legality(after))).toBe(false)
  })
})
