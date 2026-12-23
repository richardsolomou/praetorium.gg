import { describe, expect, it } from 'vitest'
import { type PickerLoadout, pickerFilterCounts, pickerRows, shownKind, unitRows } from './pickerRows'

const immortals = { id: 'immortals', name: 'Immortals', points: 70 }
const warriors = { id: 'warriors', name: 'Necron Warriors', points: 90 }
const book = [immortals, warriors]

const tesla: PickerLoadout = { id: 'a', name: 'Tesla wall', picks: [{ entryId: 'immortals', models: 10 }], points: 140 }
const gauss: PickerLoadout = { id: 'b', name: 'Gauss five', picks: [{ entryId: 'immortals' }], points: 70 }
const horde: PickerLoadout = { id: 'c', name: 'Horde', picks: [{ entryId: 'warriors', models: 20 }], points: 180 }
const retired: PickerLoadout = { id: 'd', name: 'Old guard', picks: [{ entryId: 'retired' }], points: null }
const command: PickerLoadout = {
  id: 'e',
  name: 'Royal court',
  picks: [{ entryId: 'warriors' }, { entryId: 'overlord', attachedTo: 0 }],
  points: 200,
}
const loadouts = [tesla, gauss, horde, retired]

const rows = (options: { found?: typeof book; query?: string; keeps?: (entryId: string, points: number | null | undefined) => boolean }) =>
  pickerRows({ units: book, found: options.found ?? book, loadouts, query: options.query ?? '', keeps: options.keeps ?? (() => true) })

describe('pickerRows', () => {
  it('lists each loadout under its datasheet', () => {
    expect(rows({}).loadouts.get('immortals')).toEqual([tesla, gauss])
  })

  it('finds a loadout by name and shows its datasheet', () => {
    expect(rows({ found: [], query: 'tesla' }).units).toEqual([immortals])
  })

  it('shows only the loadout whose name was searched', () => {
    expect(rows({ found: [], query: 'tesla' }).loadouts.get('immortals')).toEqual([tesla])
  })

  it('shows every loadout of a datasheet the search found', () => {
    const found = [{ ...immortals, matchReasons: [{ kind: 'keyword' as const, value: 'Infantry' }] }]
    expect(rows({ found, query: 'infantry' }).loadouts.get('immortals')).toEqual([tesla, gauss])
  })

  it('keeps a datasheet the search found ahead of one shown only for its loadout', () => {
    expect(rows({ found: [warriors], query: 'tesla' }).units.map((unit) => unit.id)).toEqual(['warriors', 'immortals'])
  })

  it('hides a loadout whose datasheet a filter hides', () => {
    expect(rows({ keeps: (entryId) => entryId !== 'warriors' }).loadouts.get('warriors')).toBeUndefined()
  })

  it('filters a loadout by its own points', () => {
    const fits = (_: string, points: number | null | undefined) => points == null || points <= 100
    expect(rows({ keeps: fits }).loadouts.get('immortals')).toEqual([gauss])
  })

  it('keeps a datasheet a filter hides in its place when one of its loadouts passes', () => {
    const keeps = (_: string, points: number | null | undefined) => points !== immortals.points
    expect(rows({ keeps }).units.map((unit) => unit.id)).toEqual(['immortals', 'warriors'])
  })

  it('reports a loadout whose datasheet the book does not offer', () => {
    expect(rows({}).unavailable).toEqual([retired])
  })

  it('reports a loadout with an attached datasheet the book does not offer', () => {
    expect(pickerRows({ units: book, found: book, loadouts: [command], query: '', keeps: () => true }).unavailable).toEqual([command])
  })

  it('lists a loadout of attached units under its own unit’s datasheet', () => {
    const offered = [...book, { id: 'overlord', name: 'Overlord', points: 85 }]
    expect(
      pickerRows({ units: offered, found: offered, loadouts: [command], query: '', keeps: () => true }).loadouts.get('warriors'),
    ).toEqual([command])
  })

  it('searches unavailable loadouts by name', () => {
    expect(rows({ found: [], query: 'tesla' }).unavailable).toEqual([])
  })

  it('lists a unit two entry IDs name once, with the loadouts either ID holds', () => {
    const { rows: units, rowOf } = unitRows([...book, { ...immortals, id: 'immortals-2', listedAs: 'immortals' }])
    const other: PickerLoadout = { id: 'f', name: 'Other ID', picks: [{ entryId: 'immortals-2' }], points: 70 }
    const listed = pickerRows({ units, found: units, loadouts: [tesla, other], query: '', keeps: () => true, rowOf })
    expect([listed.units, listed.loadouts.get('immortals'), listed.unavailable]).toEqual([book, [tesla, other], []])
  })
})

describe('pickerFilterCounts', () => {
  const big = (_: string, points: number | null | undefined) => points != null && points >= 140

  it('counts a datasheet a filter would hide when one of its loadouts passes it', () => {
    const counts = pickerFilterCounts({
      units: book,
      found: book,
      loadouts,
      query: '',
      filters: ['big'],
      active: new Set<string>(),
      widens: () => false,
      keeps: (active) => (entryId, points) => !active.has('big') || big(entryId, points),
    })
    expect(counts).toEqual({ big: 2 })
  })

  it('counts only what a filter that shows more would bring, and leaves out filters already on', () => {
    const stalker = { id: 'stalker', name: 'Tomb Stalker', points: 130 }
    const offered = [...book, stalker]
    const counts = pickerFilterCounts({
      units: offered,
      found: offered,
      loadouts: [],
      query: '',
      filters: ['legends', 'big'],
      active: new Set(['big']),
      widens: (filter) => filter === 'legends',
      keeps: (active) => (entryId) => entryId !== stalker.id || active.has('legends'),
    })
    expect(counts).toEqual({ legends: 1 })
  })
})

describe('shownKind', () => {
  it('hides a Legends datasheet until its chip is on', () => {
    expect([shownKind('legends', new Set()), shownKind('legends', new Set(['legends']))]).toEqual([false, true])
  })

  it('always shows a matched-play datasheet', () => {
    expect(shownKind(undefined, new Set())).toBe(true)
  })
})
