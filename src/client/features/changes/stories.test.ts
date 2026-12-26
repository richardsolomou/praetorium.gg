import { readdirSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { headings } from '../docs/docsOutline'
import { screenshotSizesJson } from '../docs/screenshotSizes'
import { STORIES, STORIES_MAX } from './stories'

const directory = 'src/client/features/changes/screenshots'
const files = readdirSync(directory).filter((file) => file.endsWith('.png'))

it('gives every story one screenshot of its own and keeps none left over', () => {
  expect(STORIES.map((story) => `${story.slug}.png`).toSorted()).toEqual(files.toSorted())
})

it('records the size of every screenshot so the page reserves its space', () => {
  expect(readFileSync(`${directory}/sizes.json`, 'utf8')).toBe(
    screenshotSizesJson(files.map((file) => [file.slice(0, -'.png'.length), readFileSync(`${directory}/${file}`)])),
  )
})

it('sends every story to a section its doc still has', () => {
  const missing = STORIES.filter(({ doc }) => {
    const body = readFileSync(`src/client/features/docs/content/${doc.slug}.md`, 'utf8')
    return !headings(body).some((heading) => heading.id === doc.section)
  })
  expect(missing.map((story) => story.slug)).toEqual([])
})

it('opens a released or pending line with every recent story’s title, which places it on its day', () => {
  const pending = readdirSync('.changeset').filter((file) => file.endsWith('.md'))
  const lines = [readFileSync('CHANGELOG.md', 'utf8'), ...pending.map((file) => readFileSync(`.changeset/${file}`, 'utf8'))].join('\n')
  const oldest = [...lines.matchAll(/^## \S+ \((\S+)\)$/gm)].at(-1)![1]!
  const recent = STORIES.filter((story) => story.date > oldest)
  expect(recent.filter((story) => !lines.includes(`] ${story.title}`)).map((story) => story.slug)).toEqual([])
})

it('lists the newest first and no more than the page keeps', () => {
  const dates = STORIES.map((story) => story.date)
  expect(dates).toEqual(dates.toSorted().toReversed())
  expect(STORIES.length).toBeLessThanOrEqual(STORIES_MAX)
})
