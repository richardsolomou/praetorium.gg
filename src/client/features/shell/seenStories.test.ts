import { expect, it } from 'vitest'
import { seenStory, unseenStories } from './seenStories'

const stories = [{ slug: 'third' }, { slug: 'second' }, { slug: 'first' }]

it.each([
  ['every story', { stories: ['third', 'second', 'first'] }, []],
  ['the older ones', { stories: ['second', 'first'] }, ['third']],
  ['a newer one since taken down, before another shipped', { stories: ['retired', 'second', 'first'] }, ['third']],
  ['the newest alone, as 0.378 stored it', { story: 'second' }, ['third']],
  ['a release, before there were stories', {}, ['third', 'second', 'first']],
])('after acknowledging %s, leaves the others unseen', (_, seen, unseen) => {
  expect(unseenStories(seen, stories).map(({ slug }) => slug)).toEqual(unseen)
})

it('still reads what a browser stored before there were stories', () => {
  expect(seenStory('{"version":"0.376.2","at":5}')).toEqual({ version: '0.376.2', at: 5 })
})
