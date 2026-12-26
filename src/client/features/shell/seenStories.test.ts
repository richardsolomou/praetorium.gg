import { expect, it } from 'vitest'
import { seenStory, unseenStories } from './seenStories'

const stories = [
  { slug: 'third', date: '2026-12-20' },
  { slug: 'second', date: '2026-12-10' },
  { slug: 'first', date: '2026-12-01' },
]
const at = Date.parse('2026-12-15')

it.each([
  ['the newest', 'third', []],
  ['the oldest', 'first', ['third', 'second']],
  ['one since taken down', 'retired', ['third']],
  ['a release, before there were stories', undefined, ['third', 'second', 'first']],
])('after acknowledging %s, leaves the newer stories unseen', (_, story, unseen) => {
  expect(unseenStories({ story, at }, stories).map(({ slug }) => slug)).toEqual(unseen)
})

it('still reads what a browser stored before there were stories', () => {
  expect(seenStory('{"version":"0.376.2","at":5}')).toEqual({ version: '0.376.2', at: 5 })
})
