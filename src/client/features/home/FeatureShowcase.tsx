import { Tabs as TabsPrimitive } from '@base-ui/react/tabs'
import { Link } from '@tanstack/react-router'
import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react'
import { posthog } from 'posthog-js'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { buttonClass } from '../../components/buttonClass'
import { useActiveTabInView } from '../../components/PageTabs'
import { OUTLINE_TAG } from '../../components/rosterSetup'
import { useMediaQuery } from '../../useMediaQuery'
import { DEMOS } from './FeatureDemos'
import { FEATURES, type FeatureId } from './featureList'
import { PrototypeSwitcher, usePrototypeVariant } from '../../components/PrototypeSwitcher'
import { NAME as NAME_A, VariantA } from './showcasePrototype/VariantA'
import { NAME as NAME_B, VariantB } from './showcasePrototype/VariantB'
import { NAME as NAME_C, VariantC } from './showcasePrototype/VariantC'

// PROTOTYPE (throwaway): three redesigns on `/?variant=A|B|C`; `current` is the PR's showcase for comparison.
const VARIANTS = [
  { key: 'A', name: NAME_A },
  { key: 'B', name: NAME_B },
  { key: 'C', name: NAME_C },
  { key: 'current', name: 'PR #3507 as is' },
] as const
const KEYS = VARIANTS.map((variant) => variant.key)

export function FeatureShowcase() {
  const [variant, setVariant] = usePrototypeVariant(KEYS)
  return (
    <>
      {variant === 'A' && <VariantA />}
      {variant === 'B' && <VariantB />}
      {variant === 'C' && <VariantC />}
      {variant === 'current' && <CurrentShowcase />}
      <PrototypeSwitcher variants={VARIANTS} current={variant} onChange={setVariant} />
    </>
  )
}

/*
 * On a phone the names are a row of chips that scrolls sideways above the panel, out to the screen's edges; from a wide
 * screen they stand in a column beside it.
 */
const LIST =
  'no-scrollbar phone-bleed flex gap-2 overflow-x-auto px-(--phone-bleed) pb-1 lg:mx-0 lg:flex-col lg:gap-0.5 lg:overflow-visible lg:p-0'
const TAB =
  'inline-flex h-9 flex-none items-center gap-2 rounded-full border border-edge px-3 text-sm font-semibold whitespace-nowrap text-dim outline-none hover:text-bone focus-visible:ring-[3px] focus-visible:ring-ring/50 data-active:border-parchment data-active:text-bone lg:h-auto lg:w-full lg:rounded-md lg:border-transparent lg:py-2 lg:data-active:border-transparent lg:data-active:bg-raised [&_svg]:size-4 [&_svg]:shrink-0'

/**
 * Every feature, one at a time: the names to jump to any, Previous and Next to step, and one panel showing the chosen
 * feature working on made-up data beside its line and a link to try it. Nothing moves on its own.
 */
export function CurrentShowcase() {
  const [current, setCurrent] = useState<FeatureId>(FEATURES[0].id)
  // Arrow keys follow the way the names run: across on a phone, down beside the panel.
  const wide = useMediaQuery('(min-width: 64rem)')
  const rail = useActiveTabInView<HTMLDivElement>()
  const at = FEATURES.findIndex((feature) => feature.id === current)
  const feature = FEATURES[at] ?? FEATURES[0]
  const { icon: Icon, tryIt } = feature
  const Demo = DEMOS[feature.id]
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
      className="mt-5 flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] lg:items-start lg:gap-6"
    >
      <TabsPrimitive.List ref={rail} aria-label="Features" className={LIST}>
        {FEATURES.map(({ id, icon: TabIcon, title }) => (
          <TabsPrimitive.Tab key={id} value={id} className={TAB}>
            <TabIcon aria-hidden />
            {title}
          </TabsPrimitive.Tab>
        ))}
      </TabsPrimitive.List>
      {/* The part sets the gutter, so a demo's edge-to-edge rows reach its sides on a phone as they reach the screen's. */}
      <TabsPrimitive.Panel value={current} className="min-w-0 part p-3 text-base [--gutter:--spacing(3)] sm:p-4 sm:[--gutter:--spacing(4)]">
        <h3 className="flex items-center gap-2 font-sans text-xl leading-tight font-bold normal-case">
          <Icon className="size-4.5 shrink-0 text-dim" aria-hidden />
          {feature.title}
        </h3>
        <p className="mt-2 text-dim">{feature.text}</p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          {/* A visitor stepping through features is not about to open each one; preloading would fetch its data for nothing. */}
          <Link {...tryIt.link} preload={false} className={buttonClass({ variant: 'outline', size: 'sm' })}>
            {tryIt.label} <ArrowRight aria-hidden />
          </Link>
          <span className={`${OUTLINE_TAG} border-info/50 text-info`}>Sample</span>
        </div>
        {/* Keyed, so each feature's demo mounts afresh and its headings are nested again. */}
        <div key={feature.id} ref={nestHeadings} className="mt-4">
          <Demo />
        </div>
        <div className="mt-4 flex items-center justify-between gap-3 border-t border-edge pt-3">
          <Button variant="ghost" size="sm" disabled={at === 0} onClick={() => step(-1)}>
            <ChevronLeft aria-hidden /> Previous
          </Button>
          <span className="readout text-xs text-faint">
            {at + 1} of {FEATURES.length}
          </span>
          <Button variant="ghost" size="sm" disabled={at === FEATURES.length - 1} onClick={() => step(1)}>
            Next <ChevronRight aria-hidden />
          </Button>
        </div>
      </TabsPrimitive.Panel>
    </TabsPrimitive.Root>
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
