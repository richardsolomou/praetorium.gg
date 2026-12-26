import { Link, useNavigate } from '@tanstack/react-router'
import { ArrowRight } from 'lucide-react'
import { useEffect } from 'react'
import { RELEASE_AREAS } from '../../../core/releaseNotes'
import { buttonClass } from '../../components/buttonClass'
import { PageContent, PageHeader } from '../../components/Page'
import { useDateFormatting } from '../../dates'
import { useOpenHashTarget } from '../../hashTarget'
import { SCREENSHOT_SCALE } from '../docs/screenshotSizes'
import { markStoriesSeen } from '../shell/seenStories'
import sizes from './screenshots/sizes.json'
import { STORIES, type Story } from './stories'
import { UpdatesNavigation } from './UpdatesNavigation'

/** Captured by `scripts/captureStories.ts`, one per story, named by its slug. */
const screenshots = import.meta.glob<string>('./screenshots/*.png', { query: '?no-inline', import: 'default', eager: true })

export function WhatsNewPage() {
  const navigate = useNavigate()
  useOpenHashTarget()
  useEffect(() => markStoriesSeen(), [])
  // Discord announcements linked each release here while this page was the log.
  useEffect(() => {
    const hash = window.location.hash.slice(1)
    if (hash.startsWith('release-')) void navigate({ to: '/whats-new/all', hash, replace: true })
  }, [navigate])
  return (
    <main className="w-full">
      <PageHeader title="What's new" description="The big additions to Praetorium, and where to try them.">
        <UpdatesNavigation current="stories" />
      </PageHeader>
      <PageContent className="sm:pt-6">
        <ol className="phone-bleed divide-y divide-edge">
          {STORIES.map((story, at) => (
            <StoryItem key={story.slug} story={story} first={at === 0} />
          ))}
        </ol>
        <p className="border-t border-edge pt-5 text-sm text-dim">
          Looking for a smaller change or a fix?{' '}
          <Link to="/whats-new/all" className="text-info hover:underline">
            See all changes
          </Link>
        </p>
      </PageContent>
    </main>
  )
}

function StoryItem({ story, first }: { story: Story; first: boolean }) {
  const { day } = useDateFormatting()
  const { slug, date, area, title, text, alt, link } = story
  const { label, ...target } = link
  const [width, height] = (sizes as Record<string, number[]>)[slug] ?? []
  return (
    <li
      id={slug}
      className="grid scroll-mt-header items-center gap-x-8 gap-y-4 bleed-px-0 py-7 first:pt-2 md:grid-cols-[minmax(0,30rem)_minmax(17rem,1fr)]"
    >
      <img
        src={screenshots[`./screenshots/${slug}.png`]}
        width={width && width / SCREENSHOT_SCALE}
        height={height && height / SCREENSHOT_SCALE}
        alt={alt}
        loading={first ? undefined : 'lazy'}
        className="h-auto w-full max-w-[30rem] rounded-lg border border-edge"
      />
      <div>
        <p className="text-xs text-faint">
          <time dateTime={date}>{day(date)}</time> · {RELEASE_AREAS[area]}
        </p>
        <h2 className="mt-1 text-2xl leading-tight text-bone">{title}</h2>
        <p className="mt-2 leading-relaxed text-dim">{text}</p>
        <Link {...target} className={buttonClass({ variant: 'outline', className: 'mt-4' })}>
          {label}
          <ArrowRight className="size-4" aria-hidden />
        </Link>
      </div>
    </li>
  )
}
