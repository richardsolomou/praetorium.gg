import type { OnboardingTarget } from '../onboardingTargets'
import { type ComponentProps, type ReactNode, useEffect, useRef } from 'react'
import { TabsList, TabsTrigger } from '@/components/ui/tabs'
import { fadeX, useScrollFade } from '../scrollEdges'

// A scroller clips at its padding box, so the baseline is painted inside it with room below for the active underline.
const RAIL =
  'no-scrollbar -mb-[3px] flex gap-1 overflow-x-auto bg-[linear-gradient(var(--color-edge),var(--color-edge))] bg-size-[100%_1px] bg-position-[0_calc(100%-3px)] bg-no-repeat pb-[3px]'

/*
 * The rail runs to a phone's edges with the first tab's text on the gutter; width stays auto so the bleed's negative
 * margins widen it.
 */
const BLEED = 'phone-bleed px-[max(0px,var(--phone-bleed,0px)-var(--spacing)*3.5)] max-sm:w-auto'

const GATE = 'after:absolute after:inset-x-2 after:bottom-0 after:h-[3px] after:animate-draw after:bg-parchment'

function useActiveTabInView<T extends HTMLElement>() {
  const rail = useRef<T>(null)
  const ref = useScrollFade(fadeX, rail)
  useEffect(() => {
    const element = rail.current
    if (!element) return
    const reveal = () => {
      const active = element.querySelector('[aria-current="page"], [aria-selected="true"]')
      if (!active) return
      const tab = active.getBoundingClientRect()
      const box = element.getBoundingClientRect()
      element.scrollLeft += tab.left - box.left - (box.width - tab.width) / 2
    }
    reveal()
    const observer = new MutationObserver(reveal)
    observer.observe(element, { subtree: true, attributeFilter: ['aria-current', 'aria-selected'] })
    return () => observer.disconnect()
  }, [])
  return ref
}

export function PageTabsList({
  tabs,
  bleed = true,
  ...props
}: {
  tabs: readonly { value: string; label: string; count?: number }[]
  /** Off where the rail shares its row, or sits in a column that names no `--gutter`. */
  bleed?: boolean
} & Omit<ComponentProps<typeof TabsList>, 'children'>) {
  const rail = useActiveTabInView<HTMLDivElement>()
  return (
    <TabsList ref={rail} variant="line" className={`h-auto w-full shrink-0 justify-start p-0 ${RAIL} ${bleed ? BLEED : ''}`} {...props}>
      {/* The primitive's underline variants key on an orientation attribute this setup never sets. */}
      {tabs.map(({ value, label, count }) => (
        <TabsTrigger
          key={value}
          value={value}
          className="h-11 flex-none gap-2 rounded-none px-3.5 text-[0.9375rem] font-semibold text-dim after:inset-x-2 after:-bottom-0.5 after:h-[3px] after:bg-parchment hover:text-bone data-active:text-bone data-active:after:animate-draw data-active:after:opacity-100"
        >
          {label}
          {count === undefined ? null : <span className="readout text-xs font-bold text-faint">{count}</span>}
        </TabsTrigger>
      ))}
    </TabsList>
  )
}

/**
 * At the foot of a `PageHeader` band, whose own bottom rule is the baseline, so the rail draws none.
 */
export function PageLinkTabs({ label, onboarding, children }: { label: string; onboarding?: OnboardingTarget; children: ReactNode }) {
  const rail = useActiveTabInView<HTMLElement>()
  return (
    <nav
      ref={rail}
      aria-label={label}
      data-page-link-tabs=""
      data-onboarding={onboarding}
      className={`no-scrollbar flex gap-1 overflow-x-auto ${BLEED} [--gutter:--spacing(3)]`}
    >
      {children}
    </nav>
  )
}

export const pageLinkTabClass = (current: boolean) =>
  `relative flex h-11 shrink-0 items-center gap-2 px-3.5 text-[0.9375rem] font-semibold hover:text-bone ${current ? `text-bone ${GATE}` : 'text-dim'}`
