import { expect, it } from 'vitest'
import { seenStory, unseenStories } from './seenStories'

const stories = [
  { slug: 'third', date: '2026-12-20' },
  { slug: 'second', date: '2026-12-10' },
  { slug: 'first', date: '2026-12-01' },
]
const at = Date.parse('2026-12-15')

it.each([
  ['every story', { stories: ['third', 'second', 'first'] }, []],
  ['the older ones', { stories: ['second', 'first'] }, ['third']],
  ['a newer one since taken down, before another shipped', { stories: ['retired', 'second', 'first'] }, ['third']],
  ['the newest alone, as 0.378 stored it', { story: 'second' }, ['third']],
  ['one since taken down, as 0.378 stored it', { story: 'retired' }, ['third']],
  ['a release, before there were stories', {}, ['third', 'second', 'first']],
])('after acknowledging %s, leaves the others unseen', (_, seen, unseen) => {
  expect(unseenStories({ at, ...seen }, stories).map(({ slug }) => slug)).toEqual(unseen)
})

it('still reads what a browser stored before there were stories', () => {
  expect(seenStory('{"version":"0.376.2","at":5}')).toEqual({ version: '0.376.2', at: 5 })
})
