import { useQuery } from '@tanstack/react-query'
import { MessageSquareWarning, PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { type ReactElement, type RefObject, useLayoutEffect, useRef } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { meQuery } from '../../queries'
import { countLabel } from '../../text'
import { openFeedback, openReplies, unreadReplies, useSupportTickets } from '../feedback/support'
import { NotificationsButton } from '../notifications/Notifications'
import { Account } from './Account'
import { COMMUNITY_LINKS } from './CommunityLinks'
import { UnreadDot } from './UnreadDot'

const ICON_CLASS =
  'group flex size-8 shrink-0 items-center justify-center rounded-md text-dim transition-colors hover:bg-raised/60 hover:text-bone'

/** The strip's icons carry no words open or folded, so each is always named on hover. */
function IconTooltip({ label, collapsed, children }: { label: string; collapsed: boolean; children: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger delay={0} render={children} />
      <TooltipContent side={collapsed ? 'right' : 'top'} sideOffset={8}>
        {label}
      </TooltipContent>
    </Tooltip>
  )
}

function RailFeedback({ collapsed }: { collapsed: boolean }) {
  const { tickets } = useSupportTickets()
  const unread = unreadReplies(tickets)
  const label = unread ? `Send feedback, ${countLabel(unread, 'new reply', 'new replies')}` : 'Send feedback'
  return (
    <IconTooltip label={label} collapsed={collapsed}>
      <button
        type="button"
        data-rail-moves
        aria-label={label}
        className={ICON_CLASS}
        onClick={() => openReplies(tickets) || openFeedback({ from: 'rail' })}
      >
        <span className="relative flex">
          <MessageSquareWarning aria-hidden className="size-4.5" />
          {unread ? <UnreadDot /> : null}
        </span>
      </button>
    </IconTooltip>
  )
}

/**
 * Open, the footer is two lines; folded, the same icons stand in one column. The ones that change place glide there as
 * the rail's width does, from where they stood when the toggle was pressed.
 */
function useGlide() {
  const footer = useRef<HTMLDivElement>(null)
  const before = useRef<Map<Element, DOMRect> | null>(null)
  const moving = () => [...(footer.current?.querySelectorAll('[data-rail-moves], [data-notifications-button]') ?? [])]
  // Every render, as only the one after a press finds positions to glide from.
  useLayoutEffect(() => {
    const from = before.current
    before.current = null
    if (!from || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    for (const icon of moving()) {
      const was = from.get(icon)
      if (!was) continue
      const now = icon.getBoundingClientRect()
      icon.animate([{ translate: `${was.x - now.x}px ${was.y - now.y}px` }, { translate: '0 0' }], { duration: 200, easing: 'ease-out' })
    }
  })
  return {
    footer,
    remember: () => {
      before.current = new Map(moving().map((icon) => [icon, icon.getBoundingClientRect()]))
    },
  }
}

export function RailFooter({
  frame,
  collapsed,
  onToggle,
}: {
  frame: RefObject<HTMLElement | null>
  collapsed: boolean
  onToggle: () => void
}) {
  const { data: me } = useQuery(meQuery())
  const { footer, remember } = useGlide()
  const Toggle = collapsed ? PanelLeftOpen : PanelLeftClose
  const toggleLabel = collapsed ? 'Expand navigation' : 'Collapse navigation'
  return (
    <div ref={footer} className="mt-2 px-2">
      {/* The first icon stands on the navigation icons' centre line, as `RAIL_ROW_CLASS` places them. */}
      <div className="flex items-center gap-0.5 pr-1 pl-[calc(0.625rem-0.5px)] in-data-[rail=collapsed]:flex-col in-data-[rail=collapsed]:px-0">
        <RailFeedback collapsed={collapsed} />
        <nav aria-label="Community" className="flex gap-0.5 in-data-[rail=collapsed]:flex-col">
          {COMMUNITY_LINKS.map(({ href, label, Icon }) => (
            <IconTooltip key={href} label={label} collapsed={collapsed}>
              <a href={href} data-rail-moves target="_blank" rel="noreferrer noopener" className={ICON_CLASS}>
                {/* One quiet tone, whatever the brand's own colour. */}
                <Icon className="size-4.5 opacity-65 brightness-0 invert transition-opacity group-hover:opacity-95" />
                <span className="sr-only">{label}</span>
              </a>
            </IconTooltip>
          ))}
        </nav>
        <IconTooltip label={toggleLabel} collapsed={collapsed}>
          <button
            type="button"
            data-rail-moves
            aria-label={toggleLabel}
            className={`${ICON_CLASS} ml-auto in-data-[rail=collapsed]:ml-0`}
            onClick={() => {
              remember()
              onToggle()
            }}
          >
            <Toggle aria-hidden className="size-4.5" />
          </button>
        </IconTooltip>
      </div>
      {/* The account stays last when the row turns into a column, so the bottom corner never moves. */}
      <div className="mt-2 flex items-center gap-0.5 border-t border-edge pt-2 in-data-[rail=collapsed]:flex-col-reverse">
        <Account rail={{ collapsed }} />
        {me ? <NotificationsButton beside={frame} className="mr-1 size-8 in-data-[rail=collapsed]:mr-0" /> : null}
      </div>
    </div>
  )
}
