import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { type ReactNode, useEffect, useState } from 'react'
import Markdown, { type Components } from 'react-markdown'
import { RELEASE_AREAS } from '../../../core/releaseNotes'
import { countLabel } from '../../../core/text'
import { DisclosureChevron } from '../../components/DisclosureChevron'
import { PageContent, PageHeader } from '../../components/Page'
import { useDateFormatting } from '../../dates'
import { useOpenHashTarget } from '../../hashTarget'
import { releaseNotesQuery } from '../../queries'
import { useHydrated } from '../../useClientValue'
import { SCREENSHOT_SCALE } from '../docs/screenshotSizes'
import { markStoriesSeen } from '../shell/seenStories'
import { areaHue } from './areaHue'
import { type Day, releaseDays, type Row } from './releaseDays'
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
  const { data: notes } = useQuery(releaseNotesQuery())
  useOpenHashTarget()
  useEffect(() => markStoriesSeen(), [])
  const days = releaseDays(notes ?? [], STORIES)
  const earlier = STORIES.filter(({ date }) => !days.some((day) => day.date === date))
  return (
    <main className="w-full">
      <PageHeader title="What's new">
        <UpdatesNavigation current="app" />
      </PageHeader>
      <PageContent className="sm:pt-6">
        <div className="mx-auto max-w-[36rem] space-y-9">
          {days.map((day) => (
            <DaySection key={day.date} day={day} />
          ))}
          {earlier.length ? (
            <section>
              <DayHeading>Earlier</DayHeading>
              <div className="space-y-3">
                {earlier.map((story) => (
                  <StoryCard key={story.slug} story={story} />
                ))}
              </div>
            </section>
          ) : null}
        </div>
      </PageContent>
    </main>
  )
}

const DayHeading = ({ children }: { children: ReactNode }) => <h2 className="mb-2.5 text-2xl leading-tight text-bone">{children}</h2>

const DAY = 86_400_000
const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'long', timeZone: 'UTC' })

/** The server doesn't know the reader's day, so its frame shows the date. */
function DayName({ date }: { date: string }) {
  const { day } = useDateFormatting()
  const hydrated = useHydrated()
  const [now] = useState(Date.now)
  const at = Date.parse(date)
  const ago = hydrated ? Math.floor(now / DAY) - at / DAY : Infinity
  const name = ago <= 0 ? 'Today' : ago === 1 ? 'Yesterday' : ago < 7 ? weekday.format(at) : day(date)
  return <time dateTime={date}>{name}</time>
}

function DaySection({ day: { date, stories, shown, more, fixes } }: { day: Day }) {
  const folded = [more.length ? `${more.length} more` : null, fixes.length ? countLabel(fixes.length, 'fix', 'fixes') : null]
  const [lead, ...others] = stories
  return (
    <section>
      <DayHeading>
        <DayName date={date} />
      </DayHeading>
      {lead ? (
        <div className="mb-1 space-y-3">
          <StoryCard {...lead} lead />
          {others.map((each) => (
            <StoryCard key={each.story.slug} {...each} />
          ))}
        </div>
      ) : null}
      <Rows rows={shown} />
      {folded.some(Boolean) ? (
        <details className="group border-t border-edge">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold text-info hover:text-bone [&::-webkit-details-marker]:hidden">
            {folded.filter(Boolean).join(' · ')}
            <DisclosureChevron />
          </summary>
          <Rows rows={more} />
          {fixes.length ? (
            <>
              {more.length ? <h3 className="mt-3 font-sans text-sm font-semibold tracking-normal text-faint normal-case">Fixes</h3> : null}
              <Rows rows={fixes} quiet />
            </>
          ) : null}
        </details>
      ) : null}
    </section>
  )
}

/** Changesets are markdown, so an entry can carry emphasis or code; anything block-level reads as its text. */
const inline: Components = {
  code: ({ children }) => <code className="rounded-sm bg-raised px-1 py-px text-[0.9em]">{children}</code>,
}

function Rows({ rows, quiet }: { rows: readonly Row[]; quiet?: boolean }) {
  if (!rows.length) return null
  return (
    <ul className="divide-y divide-edge/60">
      {rows.map(({ change: { area, text }, version, anchor }) => (
        <li
          key={`${version} ${text}`}
          id={anchor}
          className={`flex scroll-mt-header items-baseline gap-3 leading-snug ${areaHue(area)} ${quiet ? 'py-1.5 text-sm text-dim' : 'py-2.5 text-bone'}`}
        >
          <span
            className="size-2 shrink-0 -translate-y-px rounded-full bg-(--area)"
            title={area ? RELEASE_AREAS[area] : undefined}
            aria-hidden
          />
          <span>
            {area ? <span className="sr-only">{RELEASE_AREAS[area]}: </span> : null}
            <Markdown allowedElements={['strong', 'em', 'code']} unwrapDisallowed components={inline}>
              {text}
            </Markdown>
          </span>
        </li>
      ))}
    </ul>
  )
}

/** The picture only hints at the screen, so it is cut to fit and has no words of its own. */
function StoryCard({ story: { slug, area, title, summary, doc }, lead, anchor }: { story: Story; lead?: boolean; anchor?: string }) {
  return (
    <Link
      id={anchor}
      to="/docs/$docId"
      params={{ docId: doc.slug }}
      hash={doc.section}
      className={`flex scroll-mt-header overflow-hidden rounded-xl border border-edge bg-panel transition-colors hover:border-runner ${areaHue(area)} ${lead ? 'flex-col' : ''}`}
    >
      <span
        className={`relative shrink-0 overflow-hidden border-edge bg-void ${lead ? 'aspect-5/2 w-full border-b' : 'min-h-22 w-28 border-r'}`}
      >
        <img
          {...screenshot(slug)}
          alt=""
          loading={lead ? undefined : 'lazy'}
          className={`absolute top-0 left-0 h-auto max-w-none ${lead ? 'w-full' : 'w-[250%]'}`}
        />
      </span>
      <span className={`min-w-0 px-3.5 py-2.5 ${lead ? '' : 'self-center'}`}>
        <span className="block text-xs font-semibold text-(--area)">{RELEASE_AREAS[area]}</span>
        <span className={`block font-display leading-tight font-bold text-bone ${lead ? 'text-xl' : 'text-lg'}`}>{title}</span>
        {lead ? <span className="mt-0.5 block text-sm text-dim">{summary}</span> : null}
      </span>
    </Link>
  )
}
