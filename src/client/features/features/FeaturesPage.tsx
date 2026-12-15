import { Link } from '@tanstack/react-router'
import { ArrowRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { buttonClass } from '../../components/buttonClass'
import { PageContent, PageHeader } from '../../components/Page'
import { OUTLINE_TAG } from '../../components/rosterSetup'
import { SectionHeading } from '../../components/SectionHeading'
import { HomeClosing } from '../home/HomePitch'
import { DEMOS } from './FeatureDemos'
import { FEATURE_GROUPS, FEATURES } from './featureList'

type Feature = (typeof FEATURES)[number]

/**
 * Everything Praetorium does for a visitor deciding whether to sign up: one row per feature, its pitch beside the real
 * component drawing made-up data, rows alternating sides on a wide screen and stacked on a phone.
 */
export function FeaturesPage() {
  return (
    <main className="w-full">
      <PageHeader
        title="Features"
        description="Everything Praetorium does, each shown working on sample data. Free, and most of it needs no account."
        actions={
          <Link to="/sign-in" search={{ next: undefined, join: true }} preload={false} className={buttonClass()}>
            Create an account
          </Link>
        }
      />
      <PageContent className="space-y-10">
        {FEATURE_GROUPS.map((group) => {
          const features = FEATURES.filter((feature) => feature.group === group.id)
          // Sides alternate down the whole page, not restarting under each heading.
          const before = FEATURES.indexOf(features[0]!)
          return (
            <section key={group.id} aria-labelledby={`features-${group.id}`}>
              <SectionHeading id={`features-${group.id}`} title={group.title} count={features.length} />
              <div className="divide-y divide-edge border-t border-edge">
                {features.map((feature, at) => (
                  <FeatureRow key={feature.id} feature={feature} flipped={(before + at) % 2 === 1} />
                ))}
              </div>
            </section>
          )
        })}
      </PageContent>
      <HomeClosing />
    </main>
  )
}

function FeatureRow({ feature, flipped }: { feature: Feature; flipped: boolean }) {
  const { icon: Icon, tryIt } = feature
  const Demo = DEMOS[feature.id]
  return (
    <article
      id={feature.id}
      aria-labelledby={`${feature.id}-title`}
      className={cn(
        'grid scroll-mt-(--app-header) gap-4 py-8 lg:items-center lg:gap-8',
        flipped ? 'lg:grid-cols-[minmax(0,1fr)_minmax(0,19rem)]' : 'lg:grid-cols-[minmax(0,19rem)_minmax(0,1fr)]',
      )}
    >
      <div className={cn('min-w-0', flipped && 'lg:order-2')}>
        <h3 id={`${feature.id}-title`} className="flex items-center gap-2 font-sans text-xl leading-tight font-bold normal-case">
          <Icon className="size-4.5 shrink-0 text-dim" aria-hidden />
          {feature.title}
        </h3>
        <p className="mt-2 text-dim">{feature.text}</p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {/* A visitor reads down a long page; preloading every feature they pass would fetch its data for nothing. */}
          <Link {...tryIt.link} preload={false} className={buttonClass({ variant: 'outline', size: 'sm' })}>
            {tryIt.label} <ArrowRight aria-hidden />
          </Link>
          <span className={`${OUTLINE_TAG} border-info/50 text-info`}>Sample</span>
        </div>
      </div>
      {/* The part sets the gutter, so a demo's edge-to-edge rows reach its sides on a phone as they reach the screen's. */}
      <div
        ref={nestHeadings}
        className={cn('relative min-w-0 part p-3 [--gutter:--spacing(3)] sm:p-4 sm:[--gutter:--spacing(4)]', flipped && 'lg:order-1')}
      >
        <Demo />
      </div>
    </article>
  )
}

const FEATURE_LEVEL = 3
const headingLevel = (heading: Element) => Number(heading.tagName.slice(1))

/**
 * The demos reuse app components whose headings are written for a page of their own, from h2 down. Under the feature's
 * h3 they would break the outline, so screen readers get them one level below it, in their own order; the look stays.
 * None of the components takes a heading level, and threading one through each for this page alone would touch eight.
 */
function nestHeadings(demo: HTMLElement | null) {
  if (!demo) return
  const headings = [...demo.querySelectorAll('h1, h2, h3, h4, h5, h6')]
  const top = Math.min(...headings.map(headingLevel))
  for (const heading of headings) {
    heading.setAttribute('aria-level', String(Math.min(6, FEATURE_LEVEL + 1 + headingLevel(heading) - top)))
  }
}
