import { Tabs as TabsPrimitive } from '@base-ui/react/tabs'
import { Link } from '@tanstack/react-router'
import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react'
import { posthog } from 'posthog-js'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { cn } from '@/lib/utils'
import { buttonClass } from '../../components/buttonClass'
import { useActiveTabInView } from '../../components/PageTabs'
import { OUTLINE_TAG } from '../../components/rosterSetup'
import { useMediaQuery } from '../../useMediaQuery'
import { DEMOS } from './FeatureDemos'
import { FEATURE_GROUPS, FEATURES, type FeatureId } from './featureList'

type Feature = (typeof FEATURES)[number]

const GROUPS = FEATURE_GROUPS.map((name) => ({ name, features: FEATURES.filter((feature) => feature.group === name) }))

/*
 * On a phone the names are one group's row of chips above the stage, scrolling sideways out to the screen's edges, with
 * the groups toggled over them; from a wide screen every group stands in its own column of rows under the stage, as the
 * More page lists its links.
 */
const LIST =
  'no-scrollbar phone-bleed flex gap-2 overflow-x-auto px-(--phone-bleed) pb-1 lg:order-last lg:mx-0 lg:grid lg:grid-cols-3 lg:items-start lg:gap-6 lg:overflow-visible lg:p-0'
const TAB =
  'group/tab inline-flex h-9 flex-none items-center gap-2 rounded-full border border-edge px-3 text-sm font-semibold whitespace-nowrap text-dim outline-none hover:text-bone focus-visible:ring-[3px] focus-visible:ring-ring/50 data-active:border-parchment data-active:text-bone lg:h-10 lg:w-full lg:rounded-none lg:border-0 lg:px-2 lg:font-medium lg:hover:bg-raised lg:data-active:bg-raised [&_svg]:size-4 [&_svg]:shrink-0'

/** Fades the stage's last rows out, so a demo cut at its foot reads as one that runs on. */
const FADE = '[mask-image:linear-gradient(to_bottom,black_calc(100%-3rem),transparent)]'

/**
 * Every feature, one at a time: each drawn at the size the app draws it, on made-up data, on a stage of a fixed height
 * that cuts it at the foot; a wide screen sets a second piece of it beside the first. A strip across the stage's top names
 * it, with its line, a link to try it, and Previous and Next; the names, grouped, jump to any. Nothing moves on its own.
 */
export function FeatureShowcase() {
  const [current, setCurrent] = useState<FeatureId>(FEATURES[0].id)
  // Arrow keys follow the way the names run: across on a phone, down the columns on a wide screen.
  const wide = useMediaQuery('(min-width: 64rem)')
  const row = useActiveTabInView<HTMLDivElement>()
  const at = FEATURES.findIndex((feature) => feature.id === current)
  const feature = FEATURES[at] ?? FEATURES[0]
  const { main: Main, aside: Aside } = DEMOS[feature.id]
  const open = (id: FeatureId) => {
    setCurrent(id)
    posthog.capture('home_feature_shown', { feature: id })
  }
  const step = (by: number) => {
    const next = FEATURES[at + by]
    if (next) open(next.id)
  }

  return (
    // The primitives, as the vendored wrapper keeps `orientation` for an attribute of its own and never passes it on.
    <TabsPrimitive.Root
      value={current}
      onValueChange={(value) => {
        const chosen = FEATURES.find((candidate) => candidate.id === value)
        if (chosen) open(chosen.id)
      }}
      orientation={wide ? 'vertical' : 'horizontal'}
      className="mt-5 flex flex-col gap-4 lg:gap-6"
    >
      {/* A group opens on its first feature, so the row of names under the toggle always holds the one shown. */}
      <ToggleGroup
        value={[feature.group]}
        onValueChange={(value) => {
          const first = GROUPS.find((group) => group.name === value[0])?.features[0]
          if (first && first.group !== feature.group) open(first.id)
        }}
        variant="outline"
        size="sm"
        className="w-full lg:hidden"
        aria-label="Feature groups"
      >
        {GROUPS.map(({ name }) => (
          <ToggleGroupItem key={name} value={name} className="flex-1 whitespace-nowrap">
            {name}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <TabsPrimitive.List ref={row} aria-label="Features" className={LIST}>
        {GROUPS.map((group) => (
          <div key={group.name} role="presentation" className={cn('contents lg:block', group.name !== feature.group && 'max-lg:hidden')}>
            {/* The toggle names the groups to a screen reader; these labels only show the columns. */}
            <p aria-hidden className="eyebrow mb-1 px-2 max-lg:hidden">
              {group.name}
            </p>
            <div role="presentation" className="contents lg:block lg:divide-y lg:divide-edge lg:border-t lg:border-edge">
              {group.features.map(({ id, icon: Icon, title }) => (
                <TabsPrimitive.Tab key={id} value={id} className={TAB}>
                  <Icon aria-hidden className="lg:text-faint lg:group-data-active/tab:text-parchment" />
                  {title}
                </TabsPrimitive.Tab>
              ))}
            </div>
          </div>
        ))}
      </TabsPrimitive.List>
      <TabsPrimitive.Panel value={current} className="min-w-0">
        <Strip feature={feature} at={at} step={step} />
        <div className={`h-96 overflow-hidden pt-4 text-base lg:h-112 lg:pt-5 ${FADE}`}>
          {/*
           * Keyed, so each feature's demo mounts afresh and its headings are nested again. A wide screen sets the second
           * piece beside the main one, a hairline between them, as the app's own wide layouts do; a phone shows the main one.
           */}
          <div key={feature.id} ref={nestHeadings} className="lg:grid lg:min-h-full lg:grid-cols-2 lg:gap-6">
            <div className="min-w-0">
              <Main />
            </div>
            <div className="min-w-0 max-lg:hidden lg:border-l lg:border-edge lg:pl-6">
              <Aside />
            </div>
          </div>
        </div>
        <div className="border-t border-edge pt-3 lg:hidden">
          <TryIt feature={feature} />
        </div>
      </TabsPrimitive.Panel>
    </TabsPrimitive.Root>
  )
}

/** The stage's head: the feature's name and line, the Sample mark, its Try it link on a wide screen, and the steps. */
function Strip({ feature, at, step }: { feature: Feature; at: number; step: (by: number) => void }) {
  const { icon: Icon } = feature
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-edge pb-3">
      {/* On a phone a long name wraps in its own space, so the steps keep to the first row. */}
      <h3 className="flex min-w-0 items-center gap-2 font-sans text-lg leading-tight font-bold normal-case max-lg:flex-[1_1_0%]">
        <Icon className="size-4.5 shrink-0 text-dim" aria-hidden />
        {feature.title}
      </h3>
      <span className={`${OUTLINE_TAG} border-info/50 text-info`}>Sample</span>
      <p className="order-last w-full text-sm text-dim lg:order-none lg:w-auto lg:min-w-0 lg:flex-1">{feature.text}</p>
      <TryIt feature={feature} className="max-lg:hidden" />
      <span className="flex shrink-0 items-center gap-1">
        <Button variant="ghost" size="icon-sm" aria-label="Previous feature" disabled={at === 0} onClick={() => step(-1)}>
          <ChevronLeft aria-hidden />
        </Button>
        <span className="readout text-xs text-faint">
          {at + 1}/{FEATURES.length}
        </span>
        <Button variant="ghost" size="icon-sm" aria-label="Next feature" disabled={at === FEATURES.length - 1} onClick={() => step(1)}>
          <ChevronRight aria-hidden />
        </Button>
      </span>
    </div>
  )
}

function TryIt({ feature, className }: { feature: Feature; className?: string }) {
  return (
    // A visitor stepping through features is not about to open each one; preloading would fetch its data for nothing.
    <Link {...feature.tryIt.link} preload={false} className={buttonClass({ variant: 'outline', size: 'sm', className })}>
      {feature.tryIt.label} <ArrowRight aria-hidden />
    </Link>
  )
}

const FEATURE_LEVEL = 3
const headingLevel = (heading: Element) => Number(heading.tagName.slice(1))

/**
 * The demos reuse app components whose headings are written for a page of their own, from h2 down. Under the feature's
 * h3 they would break the outline, so screen readers get them one level below it, in their own order; the look stays.
 * None of the components takes a heading level, and threading one through each for this alone would touch eight.
 */
function nestHeadings(demo: HTMLElement | null) {
  if (!demo) return
  const headings = [...demo.querySelectorAll('h1, h2, h3, h4, h5, h6')]
  const top = Math.min(...headings.map(headingLevel))
  for (const heading of headings) {
    heading.setAttribute('aria-level', String(Math.min(6, FEATURE_LEVEL + 1 + headingLevel(heading) - top)))
  }
}
