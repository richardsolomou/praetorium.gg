import { z } from 'zod'
import { version } from '../../../../package.json'
import { parseStored, readStoredValue, useStoredValue, writeStoredValue } from '../../storedValue'
import { STORIES } from '../changes/stories'

const SEEN_KEY = 'praetorium-seen-release'

/** The What's new notice waits this long after the player last looked. */
export const NOTICE_INTERVAL = 7 * 86_400_000

/**
 * `stories` is every story on the page when it was last acknowledged. 0.378 stored the newest alone, as `story`, and
 * releases before stories neither; a tab from an older release still reads what it knows.
 */
const seenSchema = z.object({
  version: z.string(),
  at: z.number(),
  story: z.string().optional(),
  stories: z.array(z.string()).optional(),
})

/** What this browser last acknowledged and when, or null when storage is unavailable, empty or unreadable. */
export const seenStory = (stored = readStoredValue(SEEN_KEY)) => parseStored(seenSchema, stored)

export function markStoriesSeen(at = Date.now()) {
  writeStoredValue(SEEN_KEY, JSON.stringify({ version, at, story: STORIES[0]?.slug, stories: STORIES.map(({ slug }) => slug) }))
}

/** What was acknowledged, read as nothing on the server so the first frame matches. */
export function useSeenStory() {
  return seenStory(useStoredValue(SEEN_KEY))
}

/** Taking a story down leaves the others as they were, read or not. One written for an old feature is never news. */
export function unseenStories<S extends { slug: string; date: string; addedLater?: true }>(
  seen: { at: number; story?: string; stories?: readonly string[] },
  every: readonly S[],
) {
  const stories = every.filter(({ addedLater }) => !addedLater)
  if (seen.stories) return stories.filter(({ slug }) => !seen.stories!.includes(slug))
  const newest = stories.findIndex(({ slug }) => slug === seen.story)
  if (newest !== -1) return stories.slice(0, newest)
  // The one story 0.378 stored has been taken down, so only the days are left to compare.
  return seen.story === undefined ? stories : stories.filter(({ date }) => Date.parse(date) > seen.at)
}

export function useUnseenStory() {
  const seen = useSeenStory()
  return seen !== null && unseenStories(seen, STORIES).length > 0
}
