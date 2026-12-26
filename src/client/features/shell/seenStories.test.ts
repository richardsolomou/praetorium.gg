import { expect, it } from 'vitest'
import { seenStory, unseenStories } from './seenStories'

const stories = [{ slug: 'third' }, { slug: 'second' }, { slug: 'first' }]

it.each([
  ['third', []],
  ['first', ['third', 'second']],
  // Stored before there were stories, or since removed from the page.
  [undefined, ['third', 'second', 'first']],
  ['retired', ['third', 'second', 'first']],
])('after %s, leaves the newer stories unseen', (seen, unseen) => {
  expect(unseenStories(seen, stories).map((story) => story.slug)).toEqual(unseen)
})

it('still reads what a browser stored before there were stories', () => {
  expect(seenStory('{"version":"0.376.2","at":5}')).toEqual({ version: '0.376.2', at: 5 })
})
