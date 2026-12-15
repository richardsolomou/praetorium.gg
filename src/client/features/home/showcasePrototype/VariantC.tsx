/*
 * PROTOTYPE variant C, "True size, cropped + grouped switcher": the stage leads, its name, line, Try it and arrows on a
 * strip across its top; the whole demo is drawn at full size and cut at the stage's foot. Under it the features are
 * grouped Essentials / Lists / Games: three short columns on a desktop, a group toggle over one row of names on a phone.
 */
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useActiveTabInView } from '../../../components/PageTabs'
import { DEMOS } from '../FeatureDemos'
import { FEATURES, type FeatureId } from '../featureList'
import { CAPTIONS, FADE, GROUPS, SampleTag, TryIt, iconOf, nestHeadings, useFeatureStep } from './shared'

export const NAME = 'True size cropped + grouped switcher'

const titleOf = (id: FeatureId) => FEATURES.find((feature) => feature.id === id)!.title
const groupOf = (id: FeatureId) => GROUPS.findIndex((group) => group.ids.includes(id))

const NAME_BUTTON =
  'relative h-8 flex-none rounded-md px-2 text-left text-sm font-semibold whitespace-nowrap outline-none hover:text-bone focus-visible:ring-[3px] focus-visible:ring-ring/50'

export function VariantC() {
  const { feature, at, open, step, first, last } = useFeatureStep()
  const Demo = DEMOS[feature.id]
  const Icon = iconOf(feature)
  // On a phone one group's names show at a time; stepping into another group follows it.
  const [group, setGroup] = useState(0)
  useEffect(() => setGroup(groupOf(feature.id)), [feature.id])
  const row = useActiveTabInView<HTMLDivElement>()

  const name = (id: FeatureId) => (
    <button
      key={id}
      type="button"
      aria-pressed={id === feature.id}
      onClick={() => open(id)}
      className={`${NAME_BUTTON} ${id === feature.id ? 'bg-raised text-bone' : 'text-dim'}`}
    >
      {titleOf(id)}
    </button>
  )

  return (
    <div data-showcase className="mt-5 grid gap-4">
      <div className="min-w-0 overflow-hidden part p-0">
        <div className="grid gap-1 border-b border-edge bg-sunken px-3 py-2 sm:px-4 lg:flex lg:items-center lg:gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <h3 className="flex min-w-0 items-center gap-2 font-sans text-base leading-tight font-bold normal-case">
              <Icon className="size-4 shrink-0 text-dim" aria-hidden />
              <span className="truncate">{feature.title}</span>
            </h3>
            <SampleTag />
            <span className="ml-auto flex items-center gap-1 lg:hidden">
              <Button variant="ghost" size="icon-sm" aria-label="Previous feature" disabled={first} onClick={() => step(-1)}>
                <ChevronLeft aria-hidden />
              </Button>
              <Button variant="ghost" size="icon-sm" aria-label="Next feature" disabled={last} onClick={() => step(1)}>
                <ChevronRight aria-hidden />
              </Button>
            </span>
          </div>
          <p className="min-w-0 text-sm text-dim lg:flex-1 lg:truncate">{CAPTIONS[feature.id]}</p>
          <TryIt feature={feature} className="hidden lg:inline-flex" />
          <span className="hidden items-center gap-1 lg:flex">
            <Button variant="ghost" size="icon-sm" aria-label="Previous feature" disabled={first} onClick={() => step(-1)}>
              <ChevronLeft aria-hidden />
            </Button>
            <span className="readout text-xs text-faint">
              {at + 1}/{FEATURES.length}
            </span>
            <Button variant="ghost" size="icon-sm" aria-label="Next feature" disabled={last} onClick={() => step(1)}>
              <ChevronRight aria-hidden />
            </Button>
          </span>
        </div>
        {/* True size: no shrinking, cut at the stage's foot; short demos sit in its middle. */}
        <div className="relative flex h-[22rem] flex-col overflow-hidden p-3 text-base [--gutter:--spacing(3)] sm:p-4 sm:[--gutter:--spacing(4)] lg:h-[28rem] lg:p-5">
          <div className={`flex min-h-0 flex-1 flex-col ${FADE}`}>
            <div key={feature.id} ref={nestHeadings(3)} className="my-auto w-full max-w-4xl self-center">
              <Demo />
            </div>
          </div>
        </div>
        <div className="border-t border-edge px-3 py-2 lg:hidden">
          <TryIt feature={feature} />
        </div>
      </div>

      {/* Desktop: every name, in three short groups. */}
      <nav aria-label="Features" className="hidden grid-cols-3 gap-6 lg:grid">
        {GROUPS.map((each) => (
          <div key={each.label} className="grid content-start gap-1">
            <p className="text-xs text-dim">{each.label}</p>
            <div className="flex flex-wrap gap-x-1 gap-y-0.5">{each.ids.map(name)}</div>
          </div>
        ))}
      </nav>
      {/* Phone: a group toggle, then that group's names in one row that scrolls sideways. */}
      <nav aria-label="Features" className="grid gap-2 lg:hidden">
        <div className="flex gap-1 rounded-lg bg-sunken p-1">
          {GROUPS.map((each, index) => (
            <button
              key={each.label}
              type="button"
              aria-pressed={index === group}
              onClick={() => setGroup(index)}
              className={`h-8 flex-1 rounded-md text-sm font-semibold ${index === group ? 'bg-raised text-bone' : 'text-dim'}`}
            >
              {each.label}
            </button>
          ))}
        </div>
        <div ref={row} className="no-scrollbar phone-bleed flex gap-1 overflow-x-auto px-(--phone-bleed)">
          {GROUPS[group]!.ids.map(name)}
        </div>
      </nav>
    </div>
  )
}
