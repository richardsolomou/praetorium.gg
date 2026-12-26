import { z } from 'zod'
import { version } from '../../../../package.json'
import { parseStored, readStoredValue, useStoredValue, writeStoredValue } from '../../storedValue'
import { STORIES } from '../changes/stories'

const SEEN_KEY = 'praetorium-seen-release'

/** The What's new notice waits this long after the player last looked. */
export const NOTICE_INTERVAL = 7 * 86_400_000

/** `story` is missing from what a browser stored before there were stories. A tab from before them still reads `version`. */
const seenSchema = z.object({ version: z.string(), at: z.number(), story: z.string().optional() })

/** The newest story this browser last acknowledged and when, or null when storage is unavailable, empty or unreadable. */
export const seenStory = (stored = readStoredValue(SEEN_KEY)) => parseStored(seenSchema, stored)

export function markStoriesSeen(at = Date.now()) {
  writeStoredValue(SEEN_KEY, JSON.stringify({ version, at, story: STORIES[0]?.slug }))
}

/** The acknowledged story, read as nothing on the server so the first frame matches. */
export function useSeenStory() {
  return seenStory(useStoredValue(SEEN_KEY))
}

/** Once the acknowledged story has left the page, the day it was acknowledged says which ones came after. */
export function unseenStories<S extends { slug: string; date: string }>(seen: { story?: string; at: number }, stories: readonly S[]) {
  if (seen.story === undefined) return stories
  const known = stories.findIndex((story) => story.slug === seen.story)
  return known === -1 ? stories.filter((story) => Date.parse(story.date) > seen.at) : stories.slice(0, known)
}

export function useUnseenStory() {
  const seen = useSeenStory()
  return seen !== null && unseenStories(seen, STORIES).length > 0
}
