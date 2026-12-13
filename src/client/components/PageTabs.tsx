import { type ComponentProps, type ReactNode, useEffect, useRef } from 'react'
import { tabRenderResearch } from '../features/shell/tabRenderResearch'
import { TabsList, TabsTrigger } from '@/components/ui/tabs'

// A scroller clips at its padding box, so the baseline is painted inside it with room below for the active underline.
const RAIL =
  'no-scrollbar -mb-[3px] flex gap-1 overflow-x-auto bg-[linear-gradient(var(--color-edge),var(--color-edge))] bg-size-[100%_1px] bg-position-[0_calc(100%-3px)] bg-no-repeat pb-[3px]'

/*
 * On a phone the rail runs to the screen's edges, as a ruled list does, so its baseline meets them and a tab bar that
 * scrolls clips at the screen's edge. The tabs' own padding puts the first one's text on the gutter, and the rail pads
 * out whatever the gutter is wider by. Its width is left to stretch, so the bleed's negative margins widen it.
 */
const BLEED = 'phone-bleed px-[max(0px,var(--phone-bleed,0px)-var(--spacing)*3.5)] max-sm:w-auto'

// The active tab is underlined in green on the baseline.
const GATE = 'after:absolute after:inset-x-2 after:-bottom-0.5 after:h-[3px] after:animate-draw after:bg-parchment'

/** Keeps the current tab of a scrolling rail in view, on arrival and whenever the current tab changes. */
function useActiveTabInView<T extends HTMLElement>() {
  const rail = useRef<T>(null)
  useEffect(() => {
    const element = rail.current
    if (!element) return
    const reveal = (initial = false) => {
      const active = element.querySelector('[aria-current="page"], [aria-selected="true"]')
      if (!active) return
      // These rails mount at their leading edge, where the leading tab is already in view.
      if (tabRenderResearch('geometry') && initial && active === element.firstElementChild) return
      performance.mark('tab-research:geometry:start')
      const tab = active.getBoundingClientRect()
      const box = element.getBoundingClientRect()
      element.scrollLeft += tab.left - box.left - (box.width - tab.width) / 2
      performance.mark('tab-research:geometry:end')
    }
    reveal(true)
    const observer = new MutationObserver(() => reveal())
    observer.observe(element, { subtree: true, attributeFilter: ['aria-current', 'aria-selected'] })
    return () => observer.disconnect()
  }, [])
  return rail
}

/** A page's tab bar on a runner baseline, each tab with an optional count beside its label. */
export function PageTabsList({
  tabs,
  bleed = true,
  ...props
}: {
  tabs: readonly { value: string; label: string; count?: number }[]
  /** Off where the rail shares its row with something else, or sits in a column that names no `--gutter`. */
  bleed?: boolean
} & Omit<ComponentProps<typeof TabsList>, 'children'>) {
  const rail = useActiveTabInView<HTMLDivElement>()
  return (
    <TabsList ref={rail} variant="line" className={`h-auto w-full justify-start p-0 ${RAIL} ${bleed ? BLEED : ''}`} {...props}>
      {/* The primitive's underline variants key on an orientation attribute this setup never sets, so the gate is placed here. */}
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
 * Tabs that are destinations: links in a nav, drawn like `PageTabsList`, the current one marked with `aria-current="page"`.
 * They sit at the foot of a `PageHeader` band, whose phone gutter is `px-3`. On a phone the band's own bottom rule is
 * their baseline, so the rail draws none of its own a few pixels above it.
 */
export function PageLinkTabs({ label, children }: { label: string; children: ReactNode }) {
  const rail = useActiveTabInView<HTMLElement>()
  return (
    <nav ref={rail} aria-label={label} data-page-link-tabs="" className={`${RAIL} ${BLEED} [--gutter:--spacing(3)] max-sm:bg-none`}>
      {children}
    </nav>
  )
}

export const pageLinkTabClass = (current: boolean) =>
  `relative flex h-11 shrink-0 items-center gap-2 px-3.5 text-[0.9375rem] font-semibold hover:text-bone ${current ? `text-bone ${GATE}` : 'text-dim'}`
