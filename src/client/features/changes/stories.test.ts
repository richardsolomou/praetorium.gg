import { readdirSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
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

it('lists the newest first and no more than the page keeps', () => {
  const dates = STORIES.map((story) => story.date)
  expect(dates).toEqual(dates.toSorted().toReversed())
  expect(STORIES.length).toBeLessThanOrEqual(STORIES_MAX)
})
