import { Link, useNavigate } from '@tanstack/react-router'
import { useEffect } from 'react'
import { RELEASE_AREAS } from '../../../core/releaseNotes'
import { PageContent, PageHeader } from '../../components/Page'
import { useDateFormatting } from '../../dates'
import { SCREENSHOT_SCALE } from '../docs/screenshotSizes'
import { markStoriesSeen } from '../shell/seenStories'
import { areaHue } from './areaHue'
import sizes from './screenshots/sizes.json'
import { STORIES, type Story } from './stories'
import { UpdatesNavigation } from './UpdatesNavigation'

/** Captured by `scripts/captureStories.ts`, one per story, named by its slug. */
const screenshots = import.meta.glob<string>('./screenshots/*.png', { query: '?no-inline', import: 'default', eager: true })

function screenshot(slug: string) {
  const [width = 0, height = 0] = (sizes as Record<string, number[]>)[slug] ?? []
  return { src: screenshots[`./screenshots/${slug}.png`], width: width / SCREENSHOT_SCALE, height: height / SCREENSHOT_SCALE }
}

export function WhatsNewPage() {
  const navigate = useNavigate()
  useEffect(() => markStoriesSeen(), [])
  // Discord announcements link each release here, and the log is on All changes.
  useEffect(() => {
    const hash = window.location.hash.slice(1)
    if (hash.startsWith('release-')) void navigate({ to: '/whats-new/all', hash, replace: true })
  }, [navigate])
  return (
    <main className="w-full">
      <PageHeader title="What's new" description="The big additions to Praetorium, and how they work." introduction>
        <UpdatesNavigation current="stories" />
      </PageHeader>
      <PageContent className="sm:pt-6">
        <ol className="grid gap-3 md:grid-cols-2 md:gap-4">
          {STORIES.map((story, at) => (
            <li key={story.slug} className={at === 0 ? 'md:row-span-3' : undefined}>
              <StoryCard story={story} lead={at === 0} />
            </li>
          ))}
        </ol>
        <p className="mt-6 text-sm text-dim">
          Looking for a smaller change or a fix?{' '}
          <Link to="/whats-new/all" className="text-info hover:underline">
            See all changes
          </Link>
        </p>
      </PageContent>
    </main>
  )
}

/** The picture only hints at the screen, so it is cut to fit and has no words of its own. */
function StoryCard({ story, lead }: { story: Story; lead: boolean }) {
  const { slug, title, summary, doc } = story
  return (
    <Link
      to="/docs/$docId"
      params={{ docId: doc.slug }}
      hash={doc.section}
      className={`flex h-full overflow-hidden rounded-xl border border-edge bg-panel transition-colors hover:border-runner ${lead ? 'flex-col' : ''}`}
    >
      <span
        className={`relative shrink-0 overflow-hidden border-edge bg-void ${lead ? 'aspect-5/2 w-full border-b sm:aspect-video md:aspect-auto md:min-h-60 md:flex-1' : 'min-h-24 w-28 border-r lg:w-40'}`}
      >
        <img
          {...screenshot(slug)}
          alt=""
          loading={lead ? undefined : 'lazy'}
          className={`absolute top-0 left-0 h-auto max-w-none ${lead ? 'w-full' : 'w-[250%] lg:w-[200%]'}`}
        />
      </span>
      <span className={`min-w-0 ${lead ? 'px-3.5 py-3 sm:p-4' : 'self-center px-3.5 py-2.5'}`}>
        <StoryMeta story={story} />
        <h2 className={`mt-0.5 leading-tight text-bone ${lead ? 'text-xl sm:text-2xl' : 'text-lg'}`}>{title}</h2>
        <span className={`mt-1 text-sm text-dim ${lead ? 'block' : 'hidden lg:block'}`}>{summary}</span>
      </span>
    </Link>
  )
}

function StoryMeta({ story: { area, date } }: { story: Story }) {
  const { day } = useDateFormatting()
  return (
    <span className={`block text-xs text-faint ${areaHue(area)}`}>
      <span className="font-semibold text-(--area)">{RELEASE_AREAS[area]}</span> · <time dateTime={date}>{day(date)}</time>
    </span>
  )
}
