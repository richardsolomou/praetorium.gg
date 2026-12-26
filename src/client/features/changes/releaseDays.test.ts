import { expect, it } from 'vitest'
import type { ReleaseArea, ReleaseNote } from '../../../core/releaseNotes'
import { earlierMonths, releaseDays } from './releaseDays'
import type { Story } from './stories'

const change = (text: string, area: ReleaseArea = 'rosters') => ({ area, text })
const note = (version: string, date: string, features: ReleaseNote['features'], fixes: ReleaseNote['fixes'] = []): ReleaseNote => ({
  version,
  date,
  features,
  fixes,
})
const story = (title: string, date: string) => ({ slug: title, title, date, area: 'rosters', summary: '' }) as unknown as Story
const texts = (rows: readonly { change: { text: string } }[]) => rows.map((row) => row.change.text)

it('shows a story in place of the line that opens with its title, and folds what is past the day’s few lines', () => {
  const notes = [
    note('2.0.0', '2026-12-25', [change('a'), change('Play Combat Patrol: your patrol opens filled in'), change('b')], [change('fixed')]),
    note('1.9.0', '2026-12-25', [change('c'), change('d'), change('e')]),
    note('1.8.0', '2026-12-24', [change('older')]),
  ]
  const days = releaseDays(notes, [story('Play Combat Patrol', '2026-12-25')])
  expect(days.map((day) => [day.date, day.stories.length, texts(day.shown), texts(day.more), texts(day.fixes)])).toEqual([
    ['2026-12-25', 1, ['a', 'b', 'c'], ['d', 'e'], ['fixed']],
    ['2026-12-24', 0, ['older'], [], []],
  ])
})

it('shows a story on the day its line shipped, whatever date it names', () => {
  const notes = [note('2.0.0', '2026-12-25', [change('Play Combat Patrol')]), note('1.9.0', '2026-12-24', [change('a')])]
  const days = releaseDays(notes, [story('Play Combat Patrol', '2026-12-24')])
  expect(days.map((day) => day.stories.length)).toEqual([1, 0])
})

it('lets every area be seen before one area’s second line', () => {
  const features = [change('r1'), change('r2'), change('r3'), change('r4'), change('b1', 'battles'), change('s1', 'simulator')]
  expect(texts(releaseDays([note('1.0.0', '2026-12-25', features)], [])[0]!.shown)).toEqual(['r1', 'b1', 's1', 'r2'])
})

it('gives each release one place to land, its story included', () => {
  const notes = [
    note('2.0.0', '2026-12-25', [change('Play Combat Patrol'), change('a')]),
    note('1.9.0', '2026-12-25', [], [change('x'), change('y')]),
  ]
  const [day] = releaseDays(notes, [story('Play Combat Patrol', '2026-12-25')])
  expect([day!.stories[0]!.anchor, day!.shown[0]!.anchor, day!.fixes.map((row) => row.anchor)]).toEqual([
    'release-2.0.0',
    undefined,
    ['release-1.9.0', undefined],
  ])
})

it('takes the line a story tells out of the fixes too', () => {
  const notes = [note('1.9.0', '2026-12-25', [], [change('Customise units for narrative games'), change('x')])]
  const [day] = releaseDays(notes, [story('Customise units', '2026-12-25')])
  expect([day!.stories.length, day!.stories[0]!.anchor, texts(day!.fixes)]).toEqual([1, 'release-1.9.0', ['x']])
})

it('keeps the stories older than the listed days under their months', () => {
  const stories = [story('a', '2026-12-25'), story('b', '2026-12-01'), story('c', '2026-11-20'), story('d', '2026-11-02')]
  const days = releaseDays([note('1.0.0', '2026-12-25', [change('a')])], stories)
  expect(earlierMonths(days, stories).map(({ month, stories: found }) => [month, found.map(({ slug }) => slug)])).toEqual([
    ['2026-12', ['b']],
    ['2026-11', ['c', 'd']],
  ])
})
