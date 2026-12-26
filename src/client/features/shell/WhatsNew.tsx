import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { posthog } from 'posthog-js'
import { useEffect, useState } from 'react'
import { version } from '../../../../package.json'
import { Button } from '@/components/ui/button'
import { releaseQuery } from '../../queries'
import { newerRelease } from '../../releaseUpdate'
import { STORIES } from '../changes/stories'
import { markStoriesSeen, NOTICE_INTERVAL, seenStory, unseenStories, useSeenStory, useUnseenStory } from './seenStories'
import { FloatingNotice } from '../../components/FloatingNotice'

/** A first visit has nothing to compare against, so it only records the newest story. */
export function WhatsNewNotice() {
  const seen = useSeenStory()
  const [now] = useState(Date.now)
  useEffect(() => {
    if (seenStory() === null) markStoriesSeen()
  }, [])
  const { data: latest } = useQuery(releaseQuery())
  if (seen === null || now - seen.at < NOTICE_INTERVAL || (latest && newerRelease(version, latest.version))) return null
  const [newest] = unseenStories(seen.story, STORIES)
  return newest ? <Notice story={newest.slug} title={newest.title} /> : null
}

function Notice({ story, title }: { story: string; title: string }) {
  useEffect(() => {
    posthog.capture('whats_new_notice_shown', { story })
  }, [story])
  const acknowledge = (action: 'opened' | 'dismissed') => {
    posthog.capture(`whats_new_notice_${action}`, { story })
    markStoriesSeen()
  }
  return (
    <FloatingNotice aria-label="What's new" data-whats-new className="max-w-[min(40rem,calc(100%-1.5rem))] flex-wrap">
      <p className="min-w-0 basis-full px-2 text-bone sm:basis-0 sm:flex-1">
        <span className="font-semibold">New: </span>
        <span>{title}</span>
      </p>
      <span className="ml-auto flex gap-2">
        <Button size="sm" variant="outline" nativeButton={false} render={<Link to="/whats-new" onClick={() => acknowledge('opened')} />}>
          See what's new
        </Button>
        <Button size="sm" variant="ghost" onClick={() => acknowledge('dismissed')}>
          Dismiss
        </Button>
      </span>
    </FloatingNotice>
  )
}

/** Pair it with `unseenLabel`. */
export function UnseenDot() {
  return <span aria-hidden data-whats-new-unseen className="size-1.5 shrink-0 rounded-full bg-parchment" />
}

export const unseenLabel = "What's new, new story"

export function WhatsNewLink() {
  const unseen = useUnseenStory()
  return (
    <Link
      to="/whats-new"
      data-listed-in-more
      aria-label={unseen ? unseenLabel : undefined}
      className="inline-flex items-center gap-1.5 transition-colors hover:text-bone"
    >
      What's new
      {unseen ? <UnseenDot /> : null}
    </Link>
  )
}
