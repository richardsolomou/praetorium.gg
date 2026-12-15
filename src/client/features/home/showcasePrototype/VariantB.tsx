/*
 * PROTOTYPE variant B, "Scaled app frame": each feature's whole demo drawn at the app's own width and shrunk to fit one
 * fixed frame, with the features as a folded icon rail inside the frame (a tab strip along its foot on a phone), as the
 * app's own navigation is. Name, one line and Try it sit under the frame.
 */
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useActiveTabInView } from '../../../components/PageTabs'
import { useMediaQuery } from '../../../useMediaQuery'
import { DEMOS } from '../FeatureDemos'
import { FEATURES } from '../featureList'
import { CAPTIONS, SampleTag, ScaledToFit, TryIt, iconOf, nestHeadings, useFeatureStep } from './shared'

export const NAME = 'Scaled app frame + icon rail'

/** The widths the demos are drawn at before shrinking: the home's column on a desktop, a phone's screen below that. */
const DESKTOP_WIDTH = 1000
const PHONE_WIDTH = 390

export function VariantB() {
  const { feature, at, open, step, first, last } = useFeatureStep()
  const wide = useMediaQuery('(min-width: 64rem)')
  const rail = useActiveTabInView<HTMLDivElement>()
  const Demo = DEMOS[feature.id]
  const Icon = iconOf(feature)

  return (
    <div data-showcase className="mt-5 grid gap-3">
      <div className="grid h-[28rem] grid-rows-[minmax(0,1fr)_auto] overflow-hidden part p-0 lg:h-[32rem] lg:grid-cols-[3.25rem_minmax(0,1fr)] lg:grid-rows-1">
        <div
          ref={rail}
          role="tablist"
          aria-label="Features"
          aria-orientation={wide ? 'vertical' : 'horizontal'}
          className="no-scrollbar row-start-2 flex gap-0.5 overflow-x-auto border-t border-edge bg-sunken p-1.5 lg:col-start-1 lg:row-start-1 lg:flex-col lg:overflow-visible lg:border-t-0 lg:border-r lg:py-2"
        >
          {FEATURES.map((item) => {
            const ItemIcon = iconOf(item)
            const current = item.id === feature.id
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={current}
                aria-label={item.title}
                title={item.title}
                onClick={() => open(item.id)}
                className={`grid size-9 flex-none place-items-center rounded-md outline-none hover:bg-raised hover:text-bone focus-visible:ring-[3px] focus-visible:ring-ring/50 lg:size-[2.125rem] ${current ? 'bg-raised text-parchment' : 'text-dim'}`}
              >
                <ItemIcon className="size-4.5" aria-hidden />
              </button>
            )
          })}
        </div>
        {/* The page ground, so the shrunk demo reads as a screen of the app. */}
        <div role="tabpanel" className="relative min-h-0 bg-void lg:col-start-2">
          <ScaledToFit key={feature.id} width={wide ? DESKTOP_WIDTH : PHONE_WIDTH} className="absolute inset-2 lg:inset-4">
            <div ref={nestHeadings(3)} className="p-3 text-base [--gutter:--spacing(3)] sm:p-4 sm:[--gutter:--spacing(4)]">
              <Demo />
            </div>
          </ScaledToFit>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h3 className="flex items-center gap-2 font-sans text-lg leading-tight font-bold normal-case">
          <Icon className="size-4.5 shrink-0 text-dim" aria-hidden />
          {feature.title}
        </h3>
        <SampleTag />
        <p className="order-last w-full text-sm text-dim lg:order-none lg:w-auto lg:min-w-0 lg:flex-1 lg:truncate">
          {CAPTIONS[feature.id]}
        </p>
        <span className="ml-auto flex items-center gap-1.5 lg:ml-0">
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
        <TryIt feature={feature} className="order-last lg:order-none" />
      </div>
    </div>
  )
}
